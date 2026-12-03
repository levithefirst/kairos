// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {AbstractReactive} from "reactive-lib/base/AbstractReactive.sol";
import {ISystemContract} from "reactive-lib/interfaces/ISystemContract.sol";
import {IReactive} from "reactive-lib/interfaces/IReactive.sol";

import {IKairosVault} from "../interfaces/IKairosVault.sol";
import {KairosMath} from "../lib/KairosMath.sol";

/// @title KairosReactive
/// @notice The allocator brain, deployed on Reactive Lasna. It subscribes to the Uniswap V2 pair's Sync
///         events and the vault's Holdings / RebalanceSkipped events on Base Sepolia, keeps a mirror of
///         the vault's holdings, and decides, inside react(), whether the vault has drifted out of band.
///         When it has, it requests a callback to KairosVault.rebalance() via SYSTEM.requestCallbackV_1_0.
/// @dev Every decision emits PolicyDecision on Lasna so the policy is auditable on Reactscan.
///      Timers (cooldown, pending timeout) use Lasna block.timestamp; LogRecord carries no timestamp.
contract KairosReactiveMainnet is AbstractReactive, Ownable {
    // ---- Topics (computed, not pasted) ----
    uint256 public constant SYNC_TOPIC = uint256(keccak256("Sync(uint112,uint112)"));
    uint256 public constant HOLDINGS_TOPIC = uint256(keccak256("Holdings(uint256,uint256)"));
    uint256 public constant SKIPPED_TOPIC = uint256(keccak256("RebalanceSkipped(bytes32,string)"));
    uint256 public constant POLICY_TOPIC =
        uint256(keccak256("PolicyUpdated((uint16,uint16,uint16,uint16,uint32))"));

    // ---- Decision codes (emitted in PolicyDecision) ----
    uint16 public constant MIN_BAND_BPS = 2;
    uint8 public constant CODE_IN_BAND = 0;
    uint8 public constant CODE_PENDING = 1;
    uint8 public constant CODE_COOLDOWN = 2;
    uint8 public constant CODE_DUST = 3;
    uint8 public constant CODE_PAUSED = 4;
    uint8 public constant CODE_REQUEST = 9;

    struct Policy {
        uint16 targetWeightBps; // token0 value weight target
        uint16 bandBps; // ± tolerance before acting
        uint32 cooldownSec; // min seconds between callback requests (Lasna timestamp)
        uint32 pendingTimeoutSec; // after this, an unanswered request no longer blocks new ones
        uint128 minTradeValue; // dust gate, in token1 base units
    }

    error PolicyOutOfBounds();
    error GasLimitOutOfBounds();

    event PolicyDecision(bytes32 indexed originTx, uint8 code, uint256 weightBps);
    event RebalanceRequested(bytes32 indexed originTx, uint256 originBlock, uint256 weightBps, uint256 lasnaTimestamp);
    event HoldingsMirrored(bytes32 indexed originTx, uint256 bal0, uint256 bal1);
    event PendingCleared(bytes32 indexed originTx);
    event PolicyUpdated(Policy policy);
    /// @notice Target and band copied from the vault's PolicyUpdated event (the vault is the source of truth).
    event PolicyMirrored(bytes32 indexed originTx, uint16 targetWeightBps, uint16 bandBps);
    /// @notice A vault policy outside this contract's bounds was ignored (cannot happen with the deployed vault).
    event PolicyMirrorRejected(bytes32 indexed originTx, uint16 targetWeightBps, uint16 bandBps);
    event Paused(bool paused);
    event CallbackGasLimitUpdated(uint64 gasLimit);

    uint256 public immutable destChainId;
    address public immutable pair;
    address public immutable vault;

    Policy public policy;
    uint64 public callbackGasLimit;
    bool public paused;

    /// @notice Mirror of the vault's token balances, updated from its Holdings events.
    uint256 public bal0;
    uint256 public bal1;

    bool public pending;
    uint256 public pendingSince;
    uint256 public lastRequestAt;
    uint256 public requestCount;

    /// @param destChainId_ Chain of the pair and the vault (Base Sepolia, 84532).
    /// @param pair_ Uniswap V2 pair to watch.
    /// @param vault_ KairosVault to call back.
    /// @param policy_ Initial policy.
    /// @param callbackGasLimit_ Gas limit for the vault callback.
    /// @param bal0Init_ Vault token0 balance at deploy time (mirror seed).
    /// @param bal1Init_ Vault token1 balance at deploy time (mirror seed).
    constructor(
        uint256 destChainId_,
        address pair_,
        address vault_,
        Policy memory policy_,
        uint64 callbackGasLimit_,
        uint256 bal0Init_,
        uint256 bal1Init_
    ) payable Ownable(msg.sender) {
        destChainId = destChainId_;
        pair = pair_;
        vault = vault_;
        _setPolicy(policy_);
        _setGasLimit(callbackGasLimit_);
        bal0 = bal0Init_;
        bal1 = bal1Init_;

        SYSTEM.subscribe(destChainId_, pair_, SYNC_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(destChainId_, vault_, HOLDINGS_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(destChainId_, vault_, SKIPPED_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(destChainId_, vault_, POLICY_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    /// @inheritdoc IReactive
    /// @dev Never reverts on unexpected logs (a revert is still billed): unknown logs fall through.
    function react(LogRecord calldata log_) external onlySystem {
        if (log_.chainId != destChainId) return;
        bytes32 originTx = bytes32(log_.txHash);

        if (log_.contractAddress == vault) {
            if (log_.topic0 == HOLDINGS_TOPIC) {
                (uint256 b0, uint256 b1) = abi.decode(log_.data, (uint256, uint256));
                bal0 = b0;
                bal1 = b1;
                pending = false;
                emit HoldingsMirrored(originTx, b0, b1);
            } else if (log_.topic0 == SKIPPED_TOPIC) {
                pending = false;
                emit PendingCleared(bytes32(log_.topic1));
            } else if (log_.topic0 == POLICY_TOPIC) {
                _mirrorPolicy(originTx, log_.data);
            }
            return;
        }

        if (log_.contractAddress == pair && log_.topic0 == SYNC_TOPIC) {
            (uint112 r0, uint112 r1) = abi.decode(log_.data, (uint112, uint112));
            (uint8 code, uint256 weightBps) = previewDecision(r0, r1);
            emit PolicyDecision(originTx, code, weightBps);
            if (code == CODE_REQUEST) _request(originTx, log_.blockNumber, r0, r1, weightBps);
        }
    }

    /// @notice The rebalance policy. Gates, in order: paused, in band, pending, cooldown, dust; else request.
    /// @param r0 Pair reserve0 (from the Sync log).
    /// @param r1 Pair reserve1 (from the Sync log).
    /// @return code Decision code (see CODE_*).
    /// @return weightBps Mirrored vault token0 weight at the Sync price.
    function previewDecision(uint112 r0, uint112 r1) public view returns (uint8 code, uint256 weightBps) {
        Policy memory p = policy;
        weightBps = KairosMath.weight0Bps(bal0, bal1, r0, r1);
        if (paused) return (CODE_PAUSED, weightBps);
        // (a) in band
        if (KairosMath.inBand(weightBps, p.targetWeightBps, p.bandBps)) return (CODE_IN_BAND, weightBps);
        // (b) a request is in flight and has not timed out
        if (pending && block.timestamp < pendingSince + p.pendingTimeoutSec) return (CODE_PENDING, weightBps);
        // (c) cooldown since the last request
        if (lastRequestAt != 0 && block.timestamp < lastRequestAt + p.cooldownSec) {
            return (CODE_COOLDOWN, weightBps);
        }
        // (d) dust: estimated trade value (token1 units) too small to be worth a callback
        uint256 drift = weightBps > p.targetWeightBps ? weightBps - p.targetWeightBps : p.targetWeightBps - weightBps;
        uint256 tradeValue = (KairosMath.totalValueIn1(bal0, bal1, r0, r1) * drift) / KairosMath.BPS;
        if (tradeValue < p.minTradeValue) return (CODE_DUST, weightBps);
        return (CODE_REQUEST, weightBps);
    }

    function _request(bytes32 originTx, uint256 originBlock, uint112 r0, uint112 r1, uint256 weightBps) internal {
        pending = true;
        pendingSince = block.timestamp;
        lastRequestAt = block.timestamp;
        requestCount++;
        bytes memory payload = abi.encodeWithSelector(
            IKairosVault.rebalance.selector,
            address(0), // replaced by the Reactive Network with this contract's address
            originTx,
            originBlock,
            r0,
            r1
        );
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: destChainId,
                recipient: vault,
                gasLimit: callbackGasLimit,
                payload: payload
            })
        );
        emit RebalanceRequested(originTx, originBlock, weightBps, block.timestamp);
    }

    // ------------------------------------------------------------------------------------------------
    // Payments
    // ------------------------------------------------------------------------------------------------

    /// @notice Settles outstanding system-contract debt from this contract's lREACT balance. Anyone may call.
    function coverDebt() external {
        _coverDebt();
    }

    /// @notice lREACT balance held here and outstanding debt at the system contract.
    function reserveHealth() external view returns (uint256 balance, uint256 debt) {
        return (address(this).balance, SYSTEM.debt(address(this)));
    }

    // ------------------------------------------------------------------------------------------------
    // Owner
    // ------------------------------------------------------------------------------------------------

    /// @notice Reactive-side gates only. Target weight and band are owned by the vault (set there, mirrored here).
    function setGates(uint32 cooldownSec_, uint32 pendingTimeoutSec_, uint128 minTradeValue_) external onlyOwner {
        Policy memory p = policy;
        p.cooldownSec = cooldownSec_;
        p.pendingTimeoutSec = pendingTimeoutSec_;
        p.minTradeValue = minTradeValue_;
        _setPolicy(p);
    }

    /// @dev Decodes the vault's PolicyUpdated((target, band, slippage, maxTrade, cooldown)) and copies target + band.
    function _mirrorPolicy(bytes32 originTx, bytes calldata data) internal {
        (uint16 target, uint16 band,,,) = abi.decode(data, (uint16, uint16, uint16, uint16, uint32));
        if (target < 1000 || target > 9000 || band < MIN_BAND_BPS || band > 1000) {
            emit PolicyMirrorRejected(originTx, target, band);
            return;
        }
        policy.targetWeightBps = target;
        policy.bandBps = band;
        emit PolicyMirrored(originTx, target, band);
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit Paused(paused_);
    }

    function setCallbackGasLimit(uint64 gasLimit_) external onlyOwner {
        _setGasLimit(gasLimit_);
    }

    /// @notice Clears a stuck pending flag (e.g. a callback that never arrived).
    function clearPending() external onlyOwner {
        pending = false;
        emit PendingCleared(bytes32(0));
    }

    function withdrawNative(address payable to, uint256 amount) external onlyOwner {
        _pay(to, amount);
    }

    function _setPolicy(Policy memory p) internal {
        if (
            p.targetWeightBps < 1000 || p.targetWeightBps > 9000 || p.bandBps < MIN_BAND_BPS || p.bandBps > 1000
                || p.cooldownSec > 3600 || p.pendingTimeoutSec < 5 || p.pendingTimeoutSec > 600
        ) revert PolicyOutOfBounds();
        policy = p;
        emit PolicyUpdated(p);
    }

    function _setGasLimit(uint64 g) internal {
        if (g < 200_000 || g > 3_000_000) revert GasLimitOutOfBounds();
        callbackGasLimit = g;
        emit CallbackGasLimitUpdated(g);
    }
}
