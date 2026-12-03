// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {AbstractReactive} from "reactive-lib/base/AbstractReactive.sol";
import {ISystemContract} from "reactive-lib/interfaces/ISystemContract.sol";
import {IReactive} from "reactive-lib/interfaces/IReactive.sol";

import {PolicyRegistry} from "./PolicyRegistry.sol";

/// @title KairosPilotReactive
/// @notice Lasna side of Kairos Pilot. Subscribes to Chainlink ETH/USD AnswerUpdated on Base Sepolia, keeps on-chain
///         EWMA features (realized volatility = EWMA |move|, drift = EWMA signed move, both in bps), and calls back
///         PolicyRegistry.onPrice on every fresh round. That one callback activates non-vetoed AI policies, applies
///         the fallback if the agent is silent, wakes the agent with a PolicyRequested, and rebalances. No keeper.
contract KairosPilotReactive is AbstractReactive, Ownable {
    uint256 public constant ANSWER_UPDATED_TOPIC = uint256(keccak256("AnswerUpdated(int256,uint256,uint256)"));
    uint256 public constant ALPHA_BPS = 3000; // EWMA weight of the newest move
    uint256 public constant PRECISION = 100; // features stored in 1/100 bps

    error GasLimitOutOfBounds();

    event Features(bytes32 indexed originTx, int256 answer, int256 moveBps, uint256 volBps, int256 driftBps);
    event Skipped(bytes32 indexed originTx, uint8 code); // 1 stale, 2 non-positive, 3 paused
    event CallbackRequested(bytes32 indexed originTx, uint256 originBlock, int256 answer, uint256 volBps, int256 driftBps);
    event Paused(bool paused);

    uint256 public immutable destChainId;
    address public immutable aggregator;
    address public immutable registry;

    uint64 public callbackGasLimit;
    uint32 public maxPriceAgeSec;
    bool public paused;

    int256 public lastAnswer;
    uint256 public volE2; // bps * 100
    int256 public driftE2; // bps * 100
    uint256 public rounds;

    constructor(
        uint256 destChainId_,
        address aggregator_,
        address registry_,
        uint64 callbackGasLimit_,
        uint32 maxPriceAgeSec_,
        int256 lastAnswerInit_
    ) payable Ownable(msg.sender) {
        destChainId = destChainId_;
        aggregator = aggregator_;
        registry = registry_;
        _setGasLimit(callbackGasLimit_);
        maxPriceAgeSec = maxPriceAgeSec_;
        lastAnswer = lastAnswerInit_;
        SYSTEM.subscribe(destChainId_, aggregator_, ANSWER_UPDATED_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    /// @inheritdoc IReactive
    function react(LogRecord calldata log_) external onlySystem {
        if (log_.chainId != destChainId || log_.contractAddress != aggregator || log_.topic0 != ANSWER_UPDATED_TOPIC) return;
        bytes32 originTx = bytes32(log_.txHash);
        int256 answer = int256(log_.topic1);
        uint256 updatedAt = abi.decode(log_.data, (uint256));
        if (paused) { emit Skipped(originTx, 3); return; }
        if (answer <= 0) { emit Skipped(originTx, 2); return; }
        if (block.timestamp > updatedAt + maxPriceAgeSec) { emit Skipped(originTx, 1); return; }

        (int256 moveBps, uint256 v, int256 d) = previewFeatures(answer);
        lastAnswer = answer;
        volE2 = v;
        driftE2 = d;
        rounds++;
        uint256 volBps = v / PRECISION;
        int256 driftBps = d / int256(PRECISION);
        emit Features(originTx, answer, moveBps, volBps, driftBps);

        bytes memory payload = abi.encodeWithSelector(
            PolicyRegistry.onPrice.selector, address(0), originTx, log_.blockNumber, answer, volBps, driftBps
        );
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({chainId: destChainId, recipient: registry, gasLimit: callbackGasLimit, payload: payload})
        );
        emit CallbackRequested(originTx, log_.blockNumber, answer, volBps, driftBps);
    }

    /// @notice EWMA update for a new answer (pure function of state + input).
    function previewFeatures(int256 answer) public view returns (int256 moveE2Bps, uint256 v, int256 d) {
        if (lastAnswer <= 0) return (0, volE2, driftE2);
        int256 moveE2 = ((answer - lastAnswer) * 10_000 * int256(PRECISION)) / lastAnswer;
        uint256 absMove = uint256(moveE2 < 0 ? -moveE2 : moveE2);
        v = (volE2 * (10_000 - ALPHA_BPS) + absMove * ALPHA_BPS) / 10_000;
        d = (driftE2 * int256(10_000 - ALPHA_BPS) + moveE2 * int256(ALPHA_BPS)) / 10_000;
        moveE2Bps = moveE2 / int256(PRECISION);
    }

    function coverDebt() external {
        _coverDebt();
    }

    function setPaused(bool p) external onlyOwner {
        paused = p;
        emit Paused(p);
    }

    function setMaxPriceAge(uint32 s) external onlyOwner {
        maxPriceAgeSec = s;
    }

    function setCallbackGasLimit(uint64 g) external onlyOwner {
        _setGasLimit(g);
    }

    function withdrawNative(address payable to, uint256 amount) external onlyOwner {
        _pay(to, amount);
    }

    function _setGasLimit(uint64 g) internal {
        if (g < 200_000 || g > 3_000_000) revert GasLimitOutOfBounds();
        callbackGasLimit = g;
    }
}
