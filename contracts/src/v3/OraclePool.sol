// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IAggregatorV3} from "./IAggregatorV3.sol";
import {OracleMath} from "./OracleMath.sol";

/// @title OraclePool
/// @notice TESTNET DEMO VENUE. Swaps the two v3 demo tokens at the live Chainlink ETH/USD price minus a fixed fee,
///         from inventory seeded at deploy. It exists because no Base Sepolia AMM tracks the Chainlink testnet
///         price, and keeping one aligned would need an arbitrage bot (a keeper). On mainnet the vault would trade
///         on a real AMM and use the oracle as the deviation guard against the pool.
/// @dev No owner, no minting, no withdraw: the inventory only changes through swaps. Refuses stale prices.
contract OraclePool is ReentrancyGuard {
    using SafeERC20 for IERC20;

    error StalePrice(uint256 updatedAt, uint256 nowTs);
    error BadPrice();
    error MinOut(uint256 out, uint256 minOut);
    error Inventory(uint256 out, uint256 available);
    error ZeroAmount();

    event Swap(address indexed sender, bool sellEth, uint256 amountIn, uint256 amountOut, int256 price, address to);

    IERC20 public immutable eth;
    IERC20 public immutable usd;
    IAggregatorV3 public immutable feed;
    uint256 public immutable scale;
    uint256 public immutable feeBps;
    uint256 public immutable maxPriceAgeSec;

    constructor(address eth_, address usd_, address feed_, uint256 feeBps_, uint256 maxPriceAgeSec_) {
        require(eth_ != address(0) && usd_ != address(0) && feed_ != address(0), "zero");
        require(feeBps_ <= 100 && maxPriceAgeSec_ >= 60, "params");
        eth = IERC20(eth_);
        usd = IERC20(usd_);
        feed = IAggregatorV3(feed_);
        scale = 10 ** IAggregatorV3(feed_).decimals();
        feeBps = feeBps_;
        maxPriceAgeSec = maxPriceAgeSec_;
    }

    /// @notice Live price, refusing a stale or non-positive answer.
    function price() public view returns (uint256 p, int256 answer) {
        (, int256 a,, uint256 updatedAt,) = feed.latestRoundData();
        if (a <= 0) revert BadPrice();
        if (block.timestamp > updatedAt + maxPriceAgeSec) revert StalePrice(updatedAt, block.timestamp);
        return (uint256(a), a);
    }

    function quote(bool sellEth, uint256 amountIn) public view returns (uint256 out) {
        (uint256 p,) = price();
        out = (OracleMath.quote(sellEth, amountIn, p, scale) * (OracleMath.BPS - feeBps)) / OracleMath.BPS;
    }

    /// @notice Pulls `amountIn` of the input token from the caller and sends the output to `to`.
    function swap(bool sellEth, uint256 amountIn, uint256 minOut, address to) external nonReentrant returns (uint256 out) {
        if (amountIn == 0) revert ZeroAmount();
        (uint256 p, int256 answer) = price();
        out = (OracleMath.quote(sellEth, amountIn, p, scale) * (OracleMath.BPS - feeBps)) / OracleMath.BPS;
        if (out < minOut) revert MinOut(out, minOut);
        (IERC20 tin, IERC20 tout) = sellEth ? (eth, usd) : (usd, eth);
        uint256 available = tout.balanceOf(address(this));
        if (out > available) revert Inventory(out, available);
        tin.safeTransferFrom(msg.sender, address(this), amountIn);
        tout.safeTransfer(to, out);
        emit Swap(msg.sender, sellEth, amountIn, out, answer, to);
    }
}
