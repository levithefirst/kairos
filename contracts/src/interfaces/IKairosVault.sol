// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

/// @title Callback surface of KairosVault, as seen by KairosReactive.
interface IKairosVault {
    /// @notice Callback entry point. The first argument is overwritten by the Reactive Network with the
    ///         address of the reactive contract that requested the callback; the requester passes address(0).
    function rebalance(address reactiveSender, bytes32 originTx, uint256 originBlock, uint112 r0Seen, uint112 r1Seen)
        external;
}
