// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {RebalancingVault} from "./RebalancingVault.sol";

/// @title KeeperVault
/// @notice BASELINE FOR COMPARISON. The same vault, policy and rebalance code as KairosVault, triggered the way it
///         is done today: an off-chain keeper bot polls the chain and sends `rebalance()` from an allowlisted
///         address (`scripts/keeper.ts`). Used only to measure Kairos against a keeper on the same runs.
contract KeeperVault is RebalancingVault {
    error NotKeeper(address caller);

    event KeeperUpdated(address keeper);

    /// @notice The only address allowed to trigger rebalances (trust assumption: a live, honest, funded bot).
    address public keeper;

    constructor(address pair_, Policy memory policy_, address keeper_)
        RebalancingVault("Keeper Baseline Share", "kKBS", pair_, policy_)
    {
        _setKeeper(keeper_);
    }

    /// @notice Keeper entry point. `observedBlock` is the block at which the bot saw the vault out of band.
    function rebalance(uint256 observedBlock) external {
        if (msg.sender != keeper) revert NotKeeper(msg.sender);
        _rebalance(bytes32(0), observedBlock);
    }

    function setKeeper(address keeper_) external onlyOwner {
        _setKeeper(keeper_);
    }

    function _setKeeper(address keeper_) internal {
        if (keeper_ == address(0)) revert ZeroAddress();
        keeper = keeper_;
        emit KeeperUpdated(keeper_);
    }
}
