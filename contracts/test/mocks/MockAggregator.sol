// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

/// @notice Test double for a Chainlink aggregator: stores rounds and emits AnswerUpdated like the real one.
contract MockAggregator {
    event AnswerUpdated(int256 indexed current, uint256 indexed roundId, uint256 updatedAt);

    struct Round {
        int256 answer;
        uint256 updatedAt;
    }

    uint8 public immutable decimals;
    uint80 public latestRound;
    mapping(uint80 => Round) internal _rounds;
    bool public breakHistory;

    constructor(uint8 decimals_) {
        decimals = decimals_;
    }

    function push(int256 answer, uint256 updatedAt) public returns (uint80 roundId) {
        roundId = ++latestRound;
        _rounds[roundId] = Round(answer, updatedAt);
        emit AnswerUpdated(answer, roundId, updatedAt);
    }

    function push(int256 answer) external returns (uint80) {
        return push(answer, block.timestamp);
    }

    function setBreakHistory(bool b) external {
        breakHistory = b;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        Round memory r = _rounds[latestRound];
        return (latestRound, r.answer, r.updatedAt, r.updatedAt, latestRound);
    }

    function getRoundData(uint80 id) external view returns (uint80, int256, uint256, uint256, uint80) {
        require(!breakHistory, "No data present");
        Round memory r = _rounds[id];
        require(r.updatedAt != 0, "No data present");
        return (id, r.answer, r.updatedAt, r.updatedAt, id);
    }
}
