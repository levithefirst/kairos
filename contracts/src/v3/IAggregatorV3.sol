// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

/// @notice The read side of a Chainlink price feed (proxy or aggregator).
interface IAggregatorV3 {
    function decimals() external view returns (uint8);
    function latestRoundData()
        external
        view
        returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound);
    function getRoundData(uint80 roundId)
        external
        view
        returns (uint80, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound);
}

/// @notice A Chainlink proxy also exposes the aggregator behind it (the contract that emits AnswerUpdated).
interface IAggregatorProxy is IAggregatorV3 {
    function aggregator() external view returns (address);
}
