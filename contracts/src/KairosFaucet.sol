// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {DemoToken} from "./DemoToken.sol";

/// @title KairosFaucet
/// @notice TESTNET ONLY. Lets anyone get demo kETH + kUSD to try a deposit: 1 kETH and 3,000 kUSD per call, at most
///         once per hour per address (timestamp cooldown). Holds MINTER_ROLE on both demo tokens. No owner.
contract KairosFaucet {
    error TooSoon(uint256 nextAt);

    event Dripped(address indexed to, uint256 ethAmount, uint256 usdAmount);

    DemoToken public immutable kETH;
    DemoToken public immutable kUSD;
    uint256 public constant ETH_AMOUNT = 1 ether;
    uint256 public constant USD_AMOUNT = 3_000 ether;
    uint256 public constant COOLDOWN = 1 hours;

    mapping(address => uint256) public nextDripAt;

    constructor(DemoToken kETH_, DemoToken kUSD_) {
        kETH = kETH_;
        kUSD = kUSD_;
    }

    function drip() external {
        uint256 next = nextDripAt[msg.sender];
        if (block.timestamp < next) revert TooSoon(next);
        nextDripAt[msg.sender] = block.timestamp + COOLDOWN;
        kETH.mint(msg.sender, ETH_AMOUNT);
        kUSD.mint(msg.sender, USD_AMOUNT);
        emit Dripped(msg.sender, ETH_AMOUNT, USD_AMOUNT);
    }
}
