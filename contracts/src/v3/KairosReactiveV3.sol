// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {AbstractReactive} from "reactive-lib/base/AbstractReactive.sol";
import {ISystemContract} from "reactive-lib/interfaces/ISystemContract.sol";
import {IReactive} from "reactive-lib/interfaces/IReactive.sol";

import {KairosVaultV3} from "./KairosVaultV3.sol";
import {OracleMath} from "./OracleMath.sol";

/// @title KairosReactiveV3
/// @notice Kairos v3's brain on Reactive Lasna. It subscribes to AnswerUpdated on the Chainlink ETH/USD AGGREGATOR on
///         Base Sepolia (the contract that emits the event, looked up from the proxy's aggregator() at deploy and
///         pinned here), plus the vault's Holdings / RebalanceSkipped / PolicyUpdated. When a new price moves the
///         mirrored vault out of band, it requests a callback to KairosVaultV3.rebalance().
/// @dev Gates, in order: paused, stale (updatedAt older than maxPriceAgeSec on Lasna's clock), spike (jump from the
///      previous answer > maxDeviationBps), in band, pending, cooldown, dust. Every decision emits PolicyDecision.
///      If Chainlink rotates the aggregator behind the proxy, this contract must be redeployed (subscriptions are
///      set in the constructor).
contract KairosReactiveV3 is AbstractReactive, Ownable {
    uint256 public constant ANSWER_UPDATED_TOPIC = uint256(keccak256("AnswerUpdated(int256,uint256,uint256)"));
    uint256 public constant HOLDINGS_TOPIC = uint256(keccak256("Holdings(uint256,uint256)"));
    uint256 public constant SKIPPED_TOPIC = uint256(keccak256("RebalanceSkipped(bytes32,string)"));
    uint256 public constant POLICY_TOPIC =
        uint256(keccak256("PolicyUpdated((uint16,uint16,uint16,uint16,uint32,uint32,uint16))"));

    uint8 public constant CODE_IN_BAND = 0;
    uint8 public constant CODE_PENDING = 1;
    uint8 public constant CODE_COOLDOWN = 2;
    uint8 public constant CODE_DUST = 3;
    uint8 public constant CODE_PAUSED = 4;
    uint8 public constant CODE_STALE = 5;
    uint8 public constant CODE_SPIKE = 6;
    uint8 public constant CODE_REQUEST = 9;

    struct Policy {
        uint16 targetWeightBps;
        uint16 bandBps;
        uint32 cooldownSec; // Lasna timestamp
        uint32 pendingTimeoutSec;
        uint32 maxPriceAgeSec;
        uint16 maxDeviationBps;
        uint128 minTradeValue; // dust gate, USD units (18 decimals)
    }

    error PolicyOutOfBounds();
    error GasLimitOutOfBounds();

    event PolicyDecision(bytes32 indexed originTx, uint8 code, uint256 weightBps, int256 answer);
    event RebalanceRequested(bytes32 indexed originTx, uint256 originBlock, uint256 weightBps, int256 answer, uint256 lasnaTimestamp);
    event HoldingsMirrored(bytes32 indexed originTx, uint256 ethBal, uint256 usdBal);
    event PendingCleared(bytes32 indexed originTx);
    event PolicyUpdated(Policy policy);
    event PolicyMirrored(bytes32 indexed originTx, uint16 targetWeightBps, uint16 bandBps, uint32 maxPriceAgeSec, uint16 maxDeviationBps);
    event PolicyMirrorRejected(bytes32 indexed originTx);
    event Paused(bool paused);

    uint256 public immutable destChainId;
    address public immutable aggregator;
    address public immutable vault;
    uint256 public immutable scale;

    Policy public policy;
    uint64 public callbackGasLimit;
    bool public paused;

    uint256 public ethBal;
    uint256 public usdBal;
    int256 public lastAnswer;

    bool public pending;
    uint256 public pendingSince;
    uint256 public lastRequestAt;
    uint256 public requestCount;

    /// @param aggregator_ The Chainlink aggregator behind the ETH/USD proxy (NOT the proxy: the proxy emits nothing).
    /// @param feedDecimals_ The feed's decimals (8 for ETH/USD).
    constructor(
        uint256 destChainId_,
        address aggregator_,
        address vault_,
        uint8 feedDecimals_,
        Policy memory policy_,
        uint64 callbackGasLimit_,
        uint256 ethBalInit_,
        uint256 usdBalInit_,
        int256 lastAnswerInit_
    ) payable Ownable(msg.sender) {
        destChainId = destChainId_;
        aggregator = aggregator_;
        vault = vault_;
        scale = 10 ** feedDecimals_;
        _setPolicy(policy_);
        _setGasLimit(callbackGasLimit_);
        ethBal = ethBalInit_;
        usdBal = usdBalInit_;
        lastAnswer = lastAnswerInit_;

        SYSTEM.subscribe(destChainId_, aggregator_, ANSWER_UPDATED_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(destChainId_, vault_, HOLDINGS_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(destChainId_, vault_, SKIPPED_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(destChainId_, vault_, POLICY_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    /// @inheritdoc IReactive
    /// @dev Never reverts on unexpected logs (a revert is still billed).
    function react(LogRecord calldata log_) external onlySystem {
        if (log_.chainId != destChainId) return;
        bytes32 originTx = bytes32(log_.txHash);

        if (log_.contractAddress == vault) {
            if (log_.topic0 == HOLDINGS_TOPIC) {
                (uint256 e, uint256 u) = abi.decode(log_.data, (uint256, uint256));
                ethBal = e;
                usdBal = u;
                pending = false;
                emit HoldingsMirrored(originTx, e, u);
            } else if (log_.topic0 == SKIPPED_TOPIC) {
                pending = false;
                emit PendingCleared(bytes32(log_.topic1));
            } else if (log_.topic0 == POLICY_TOPIC) {
                _mirrorPolicy(originTx, log_.data);
            }
            return;
        }

        if (log_.contractAddress == aggregator && log_.topic0 == ANSWER_UPDATED_TOPIC) {
            // AnswerUpdated(int256 indexed current, uint256 indexed roundId, uint256 updatedAt)
            int256 answer = int256(log_.topic1);
            uint256 updatedAt = abi.decode(log_.data, (uint256));
            (uint8 code, uint256 weightBps) = previewDecision(answer, updatedAt);
            lastAnswer = answer;
            emit PolicyDecision(originTx, code, weightBps, answer);
            if (code == CODE_REQUEST) _request(originTx, log_.blockNumber, weightBps, answer, updatedAt);
        }
    }

    /// @notice The policy, for a new answer. Pure function of state + inputs (no side effects).
    function previewDecision(int256 answer, uint256 updatedAt) public view returns (uint8 code, uint256 weightBps) {
        Policy memory p = policy;
        if (answer <= 0) return (CODE_STALE, 0);
        weightBps = OracleMath.ethWeightBps(ethBal, usdBal, uint256(answer), scale);
        if (paused) return (CODE_PAUSED, weightBps);
        if (block.timestamp > updatedAt + p.maxPriceAgeSec) return (CODE_STALE, weightBps);
        if (lastAnswer > 0 && OracleMath.deviationBps(uint256(answer), uint256(lastAnswer)) > p.maxDeviationBps) {
            return (CODE_SPIKE, weightBps);
        }
        if (OracleMath.inBand(weightBps, p.targetWeightBps, p.bandBps)) return (CODE_IN_BAND, weightBps);
        if (pending && block.timestamp < pendingSince + p.pendingTimeoutSec) return (CODE_PENDING, weightBps);
        if (lastRequestAt != 0 && block.timestamp < lastRequestAt + p.cooldownSec) return (CODE_COOLDOWN, weightBps);
        uint256 drift = weightBps > p.targetWeightBps ? weightBps - p.targetWeightBps : p.targetWeightBps - weightBps;
        uint256 value = OracleMath.ethValue(ethBal, uint256(answer), scale) + usdBal;
        if ((value * drift) / OracleMath.BPS < p.minTradeValue) return (CODE_DUST, weightBps);
        return (CODE_REQUEST, weightBps);
    }

    function _request(bytes32 originTx, uint256 originBlock, uint256 weightBps, int256 answer, uint256 updatedAt) internal {
        pending = true;
        pendingSince = block.timestamp;
        lastRequestAt = block.timestamp;
        requestCount++;
        bytes memory payload = abi.encodeWithSelector(
            KairosVaultV3.rebalance.selector,
            address(0), // replaced by the Reactive Network with this contract's address
            originTx,
            originBlock,
            answer,
            updatedAt
        );
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({chainId: destChainId, recipient: vault, gasLimit: callbackGasLimit, payload: payload})
        );
        emit RebalanceRequested(originTx, originBlock, weightBps, answer, block.timestamp);
    }

    // ---- payments ----

    function coverDebt() external {
        _coverDebt();
    }

    function reserveHealth() external view returns (uint256 balance, uint256 debt) {
        return (address(this).balance, SYSTEM.debt(address(this)));
    }

    // ---- owner ----

    function setGates(uint32 cooldownSec_, uint32 pendingTimeoutSec_, uint128 minTradeValue_) external onlyOwner {
        Policy memory p = policy;
        p.cooldownSec = cooldownSec_;
        p.pendingTimeoutSec = pendingTimeoutSec_;
        p.minTradeValue = minTradeValue_;
        _setPolicy(p);
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit Paused(paused_);
    }

    function clearPending() external onlyOwner {
        pending = false;
        emit PendingCleared(bytes32(0));
    }

    function setCallbackGasLimit(uint64 gasLimit_) external onlyOwner {
        _setGasLimit(gasLimit_);
    }

    function withdrawNative(address payable to, uint256 amount) external onlyOwner {
        _pay(to, amount);
    }

    /// @dev Copies target, band, max price age and max deviation from the vault's PolicyUpdated.
    function _mirrorPolicy(bytes32 originTx, bytes calldata data) internal {
        (uint16 target, uint16 band,,,, uint32 maxAge, uint16 maxDev) =
            abi.decode(data, (uint16, uint16, uint16, uint16, uint32, uint32, uint16));
        if (target < 1000 || target > 9000 || band < 5 || band > 1000 || maxAge < 60 || maxAge > 86400 || maxDev < 10 || maxDev > 5000) {
            emit PolicyMirrorRejected(originTx);
            return;
        }
        policy.targetWeightBps = target;
        policy.bandBps = band;
        policy.maxPriceAgeSec = maxAge;
        policy.maxDeviationBps = maxDev;
        emit PolicyMirrored(originTx, target, band, maxAge, maxDev);
    }

    function _setPolicy(Policy memory p) internal {
        if (
            p.targetWeightBps < 1000 || p.targetWeightBps > 9000 || p.bandBps < 5 || p.bandBps > 1000 || p.cooldownSec > 3600
                || p.pendingTimeoutSec < 5 || p.pendingTimeoutSec > 600 || p.maxPriceAgeSec < 60 || p.maxPriceAgeSec > 86400
                || p.maxDeviationBps < 10 || p.maxDeviationBps > 5000
        ) revert PolicyOutOfBounds();
        policy = p;
        emit PolicyUpdated(p);
    }

    function _setGasLimit(uint64 g) internal {
        if (g < 200_000 || g > 3_000_000) revert GasLimitOutOfBounds();
        callbackGasLimit = g;
    }
}
