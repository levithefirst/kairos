// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {AbstractCallback} from "reactive-lib/base/AbstractCallback.sol";
import {IPayable} from "reactive-lib/interfaces/IPayable.sol";

import {PilotVault} from "./PilotVault.sol";
import {PilotScorer} from "./PilotScorer.sol";

/// @title PolicyRegistry (Kairos Pilot)
/// @notice The AI policy loop's on-chain half. KairosPilotReactive (Lasna) delivers every Chainlink round here with
///         on-chain volatility/drift features. The registry then, inside that one callback:
///           1. activates a pending AI policy whose veto window has passed (or drops a vetoed one),
///           2. applies the fallback policy if the agent stayed silent past `agentTimeoutSec`,
///           3. opens a new PolicyRequested for the agent when the request interval has passed,
///           4. rebalances the vault.
///         The agent answers with an EIP-712 signed PolicyUpdate. The registry enforces hard bounds, a max step per
///         update, a min interval, nonce replay protection, and caps the band to within +/- tolBps of the on-chain
///         PilotScorer network's output. The owner may veto any pending policy during the veto window.
contract PolicyRegistry is Ownable, EIP712, AbstractCallback {
    bytes32 public constant POLICY_TYPEHASH = keccak256(
        "PolicyUpdate(uint64 requestId,uint64 nonce,uint16 bandBps,uint16 targetWeightBps,bytes32 reasoningHash,bytes32 modelId,uint64 deadline)"
    );

    struct PolicyUpdate {
        uint64 requestId;
        uint64 nonce;
        uint16 bandBps;
        uint16 targetWeightBps;
        bytes32 reasoningHash;
        bytes32 modelId;
        uint64 deadline;
    }

    struct Config {
        uint16 minBand;
        uint16 maxBand;
        uint16 minTarget;
        uint16 maxTarget;
        uint16 maxBandStep;
        uint16 maxTargetStep;
        uint16 scorerTolBps; // AI band must sit within scorer*(1 +/- tol)
        uint32 minIntervalSec; // between accepted submissions
        uint32 vetoWindowSec;
        uint32 agentTimeoutSec;
        uint32 requestIntervalSec;
    }

    struct Pending {
        uint64 requestId;
        uint16 bandBps;
        uint16 targetWeightBps;
        uint16 proposedBandBps;
        uint16 scorerBandBps;
        uint64 readyAt;
        bool exists;
        bool vetoed;
    }

    error OutOfBounds();
    error StepTooLarge();
    error TooSoon();
    error BadNonce();
    error BadSigner();
    error StaleRequest();
    error Expired();
    error NoPending();
    error VetoClosed();
    error BadConfig();

    event PolicyRequested(
        uint64 indexed requestId, uint256 volBps, int256 driftBps, uint16 scorerBandBps, int256 answer, uint16 activeBandBps, uint16 activeTargetBps
    );
    event PolicyProposed(
        uint64 indexed requestId,
        uint64 nonce,
        uint16 proposedBandBps,
        uint16 bandBps,
        uint16 targetWeightBps,
        uint16 scorerBandBps,
        bytes32 reasoningHash,
        bytes32 modelId,
        uint64 readyAt
    );
    event ScorerCapped(uint64 indexed requestId, uint16 proposedBandBps, uint16 scorerBandBps, uint16 cappedBandBps);
    event PolicyVetoed(uint64 indexed requestId, address by);
    event PolicyActivated(uint64 indexed requestId, uint16 bandBps, uint16 targetWeightBps, bytes32 originTx);
    event FallbackApplied(uint64 indexed requestId, uint16 bandBps, uint16 targetWeightBps, bytes32 originTx);
    event PriceProcessed(bytes32 indexed originTx, int256 answer, uint256 volBps, int256 driftBps);
    event RebalanceFailed(bytes32 indexed originTx);
    event AgentSet(address agent);
    event ConfigSet(Config config);

    PilotVault public immutable vault;
    address public agent;
    Config public config;

    uint16 public activeBand;
    uint16 public activeTarget;
    uint16 public immutable fallbackBand;
    uint16 public immutable fallbackTarget;

    uint256 public lastVolBps;
    int256 public lastDriftBps;

    uint64 public currentRequestId;
    bool public requestOpen;
    uint64 public requestedAt;
    uint64 public lastRequestAt;
    uint64 public lastSubmitAt;
    uint64 public nextNonce;
    Pending public pending;

    uint256 public activations;
    uint256 public fallbacks;
    uint256 public vetoes;

    constructor(
        address callbackProxy_,
        address callbackSender_,
        address vault_,
        address agent_,
        Config memory config_,
        uint16 fallbackBand_,
        uint16 fallbackTarget_
    )
        payable
        Ownable(msg.sender)
        EIP712("KairosPilot", "1")
        AbstractCallback(IPayable(payable(callbackProxy_)), callbackSender_)
    {
        require(vault_ != address(0) && agent_ != address(0), "zero");
        vault = PilotVault(payable(vault_));
        agent = agent_;
        _setConfig(config_);
        _checkBounds(fallbackBand_, fallbackTarget_);
        fallbackBand = fallbackBand_;
        fallbackTarget = fallbackTarget_;
        activeBand = fallbackBand_;
        activeTarget = fallbackTarget_;
        emit AgentSet(agent_);
    }

    // ---------------------------------------------------------------- agent

    function digest(PolicyUpdate calldata u) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    POLICY_TYPEHASH, u.requestId, u.nonce, u.bandBps, u.targetWeightBps, u.reasoningHash, u.modelId, u.deadline
                )
            )
        );
    }

    /// @notice What the on-chain network recommends for the latest features.
    function scorerBand() public view returns (uint16) {
        Config memory c = config;
        return PilotScorer.score(lastVolBps, lastDriftBps, c.minBand, c.maxBand);
    }

    /// @notice Anyone may relay; only the agent's signature counts.
    function submitPolicy(PolicyUpdate calldata u, bytes calldata sig) external {
        if (block.timestamp > u.deadline) revert Expired();
        if (ECDSA.recover(digest(u), sig) != agent) revert BadSigner();
        if (u.nonce != nextNonce) revert BadNonce();
        if (!requestOpen || u.requestId != currentRequestId) revert StaleRequest();
        Config memory c = config;
        _checkBounds(u.bandBps, u.targetWeightBps);
        if (lastSubmitAt != 0 && block.timestamp < lastSubmitAt + c.minIntervalSec) revert TooSoon();

        uint16 s = PilotScorer.score(lastVolBps, lastDriftBps, c.minBand, c.maxBand);
        uint16 band = _capToScorer(u.bandBps, s, c);
        if (band != u.bandBps) emit ScorerCapped(u.requestId, u.bandBps, s, band);
        if (_diff(band, activeBand) > c.maxBandStep || _diff(u.targetWeightBps, activeTarget) > c.maxTargetStep) {
            revert StepTooLarge();
        }

        nextNonce = u.nonce + 1;
        lastSubmitAt = uint64(block.timestamp);
        requestOpen = false;
        uint64 readyAt = uint64(block.timestamp) + c.vetoWindowSec;
        pending = Pending(u.requestId, band, u.targetWeightBps, u.bandBps, s, readyAt, true, false);
        emit PolicyProposed(u.requestId, u.nonce, u.bandBps, band, u.targetWeightBps, s, u.reasoningHash, u.modelId, readyAt);
    }

    // ---------------------------------------------------------------- human

    function veto() external onlyOwner {
        Pending memory p = pending;
        if (!p.exists || p.vetoed) revert NoPending();
        if (block.timestamp >= p.readyAt) revert VetoClosed();
        pending.vetoed = true;
        vetoes++;
        emit PolicyVetoed(p.requestId, msg.sender);
    }

    function setAgent(address agent_) external onlyOwner {
        require(agent_ != address(0), "zero");
        agent = agent_;
        emit AgentSet(agent_);
    }

    function setConfig(Config calldata c) external onlyOwner {
        _setConfig(c);
    }

    // ---------------------------------------------------------------- reactive callback

    /// @notice Delivered by the Reactive callback proxy for every Chainlink round (KairosPilotReactive on Lasna).
    function onPrice(
        address reactiveSender,
        bytes32 originTx,
        uint256 originBlock,
        int256 answer,
        uint256 volBps,
        int256 driftBps
    ) external onlyServiceProvider onlyCallbackSender(reactiveSender) {
        lastVolBps = volBps;
        lastDriftBps = driftBps;
        emit PriceProcessed(originTx, answer, volBps, driftBps);
        Config memory c = config;

        Pending memory p = pending;
        if (p.exists) {
            if (p.vetoed) {
                delete pending;
            } else if (block.timestamp >= p.readyAt) {
                delete pending;
                _apply(p.bandBps, p.targetWeightBps);
                activations++;
                emit PolicyActivated(p.requestId, p.bandBps, p.targetWeightBps, originTx);
            }
        } else if (requestOpen && block.timestamp > requestedAt + c.agentTimeoutSec) {
            requestOpen = false;
            _apply(fallbackBand, fallbackTarget);
            fallbacks++;
            emit FallbackApplied(currentRequestId, fallbackBand, fallbackTarget, originTx);
        }

        if (!requestOpen && !pending.exists && (lastRequestAt == 0 || block.timestamp >= lastRequestAt + c.requestIntervalSec)) {
            currentRequestId++;
            requestOpen = true;
            requestedAt = uint64(block.timestamp);
            lastRequestAt = uint64(block.timestamp);
            uint16 s = PilotScorer.score(volBps, driftBps, c.minBand, c.maxBand);
            emit PolicyRequested(currentRequestId, volBps, driftBps, s, answer, activeBand, activeTarget);
        }

        try vault.pilotRebalance(originTx, originBlock, answer) {}
        catch {
            emit RebalanceFailed(originTx);
        }
    }

    // ---------------------------------------------------------------- internal

    function _apply(uint16 band, uint16 target) internal {
        activeBand = band;
        activeTarget = target;
        vault.applyPilotPolicy(target, band);
    }

    function _capToScorer(uint16 band, uint16 s, Config memory c) internal pure returns (uint16) {
        uint256 lo = (uint256(s) * (10_000 - c.scorerTolBps)) / 10_000;
        uint256 hi = (uint256(s) * (10_000 + c.scorerTolBps)) / 10_000;
        if (lo < c.minBand) lo = c.minBand;
        if (hi > c.maxBand) hi = c.maxBand;
        if (band < lo) return uint16(lo);
        if (band > hi) return uint16(hi);
        return band;
    }

    function _checkBounds(uint16 band, uint16 target) internal view {
        Config memory c = config;
        if (band < c.minBand || band > c.maxBand || target < c.minTarget || target > c.maxTarget) revert OutOfBounds();
    }

    function _diff(uint16 a, uint16 b) internal pure returns (uint256) {
        return a > b ? a - b : b - a;
    }

    function _setConfig(Config memory c) internal {
        // Outer limits match the vault's own policy bounds (band 5..1000, target 1000..9000).
        if (
            c.minBand < 5 || c.maxBand > 1000 || c.minBand > c.maxBand || c.minTarget < 1000 || c.maxTarget > 9000
                || c.minTarget > c.maxTarget || c.scorerTolBps > 9000 || c.vetoWindowSec > 1 days
                || c.agentTimeoutSec < c.vetoWindowSec
        ) revert BadConfig();
        config = c;
        emit ConfigSet(c);
    }
}
