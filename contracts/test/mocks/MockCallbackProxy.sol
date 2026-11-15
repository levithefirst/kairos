// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

/// @notice Test double for the Reactive callback proxy on the destination chain (debt accounting only).
///         Tests prank this address when delivering callbacks.
contract MockCallbackProxy {
    mapping(address => uint256) public debt;

    function setDebt(address who, uint256 amount) external {
        debt[who] = amount;
    }

    receive() external payable {
        uint256 d = debt[msg.sender];
        debt[msg.sender] = msg.value >= d ? 0 : d - msg.value;
    }
}
