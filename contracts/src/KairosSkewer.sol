// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {IUniswapV2PairLike} from "./interfaces/IUniswapV2.sol";
import {DemoToken} from "./DemoToken.sol";
import {KairosMath} from "./lib/KairosMath.sol";

/// @title KairosSkewer
/// @notice TESTNET DEMO TRIGGER. A permissionless "market move": anyone may call `skew()` once the
///         timestamp cooldown has passed. It swings the pair's price to anchor × (1 − skewBps) when the price
///         is at or above the anchor, or to anchor × (1 + skewBps) when below. The oscillation is bounded
///         around the anchor forever, so the demo repeats without anyone refilling tokens: the skewer reuses
///         what it holds and mints only the shortfall of the input token (it holds MINTER_ROLE on both
///         demo tokens). No owner, no admin functions.
/// @dev Price = quote per base, WAD (1e18). Cooldown uses block.timestamp, never block counts.
contract KairosSkewer {
    using SafeERC20 for IERC20;

    error TooEarly(uint256 nextSkewAt, uint256 nowTimestamp);

    event Skewed(bool down, uint256 amountIn, uint256 priceBefore, uint256 priceAfter, uint256 timestamp);

    IUniswapV2PairLike public immutable pair;
    DemoToken public immutable base;
    DemoToken public immutable quote;
    bool public immutable baseIsToken0;
    uint256 public immutable anchorPriceWad;
    uint256 public immutable skewBps;
    uint256 public immutable cooldownSec;

    uint256 public nextSkewAt;
    uint256 public skewCount;

    /// @param pair_ Pair of `base_` and `quote_`.
    /// @param base_ Base token (kETH). Its price in quote is what the skewer moves.
    /// @param quote_ Quote token (kUSD).
    /// @param skewBps_ Size of each swing away from the anchor (800 = 8%).
    /// @param cooldownSec_ Minimum seconds between skews.
    constructor(address pair_, address base_, address quote_, uint256 skewBps_, uint256 cooldownSec_) {
        require(skewBps_ > 0 && skewBps_ < 5000, "skewBps");
        pair = IUniswapV2PairLike(pair_);
        base = DemoToken(base_);
        quote = DemoToken(quote_);
        baseIsToken0 = IUniswapV2PairLike(pair_).token0() == base_;
        require(baseIsToken0 || IUniswapV2PairLike(pair_).token1() == base_, "pair");
        skewBps = skewBps_;
        cooldownSec = cooldownSec_;
        anchorPriceWad = spotPriceWad();
        require(anchorPriceWad > 0, "empty pair");
    }

    /// @notice Pushes the price to the far side of the anchor. Permissionless; reverts TooEarly inside cooldown.
    /// @return down True if the base price was pushed down.
    /// @return amountIn Input tokens swapped into the pair.
    function skew() external returns (bool down, uint256 amountIn) {
        if (block.timestamp < nextSkewAt) revert TooEarly(nextSkewAt, block.timestamp);
        nextSkewAt = block.timestamp + cooldownSec;
        skewCount++;

        (uint256 rb, uint256 rq) = _reserves();
        uint256 priceBefore = Math.mulDiv(rq, 1e18, rb);
        down = priceBefore >= anchorPriceWad;
        uint256 target = down
            ? (anchorPriceWad * (KairosMath.BPS - skewBps)) / KairosMath.BPS
            : (anchorPriceWad * (KairosMath.BPS + skewBps)) / KairosMath.BPS;

        // Constant product: k = rb·rq, price = rq/rb. Reserve of the input token that hits `target`:
        //   down (sell base):  rb' = sqrt(k / P)      up (sell quote): rq' = sqrt(k · P)
        uint256 k = rb * rq;
        DemoToken tokenIn;
        uint256 amountOut;
        if (down) {
            uint256 rbTarget = Math.sqrt(Math.mulDiv(k, 1e18, target));
            amountIn = rbTarget > rb ? rbTarget - rb : 0;
            tokenIn = base;
            amountOut = KairosMath.getAmountOut(amountIn, rb, rq);
        } else {
            uint256 rqTarget = Math.sqrt(Math.mulDiv(k, target, 1e18));
            amountIn = rqTarget > rq ? rqTarget - rq : 0;
            tokenIn = quote;
            amountOut = KairosMath.getAmountOut(amountIn, rq, rb);
        }
        require(amountIn > 0 && amountOut > 0, "no move");

        uint256 held = tokenIn.balanceOf(address(this));
        if (held < amountIn) tokenIn.mint(address(this), amountIn - held);
        IERC20(address(tokenIn)).safeTransfer(address(pair), amountIn);

        bool outIs0 = down ? !baseIsToken0 : baseIsToken0; // down: receive quote; up: receive base
        pair.swap(outIs0 ? amountOut : 0, outIs0 ? 0 : amountOut, address(this), "");

        emit Skewed(down, amountIn, priceBefore, spotPriceWad(), block.timestamp);
    }

    /// @notice Spot price of base in quote, WAD.
    function spotPriceWad() public view returns (uint256) {
        (uint256 rb, uint256 rq) = _reserves();
        if (rb == 0) return 0;
        return Math.mulDiv(rq, 1e18, rb);
    }

    /// @notice Seconds until `skew()` is callable (0 = now).
    function secondsUntilNextSkew() external view returns (uint256) {
        return block.timestamp >= nextSkewAt ? 0 : nextSkewAt - block.timestamp;
    }

    function _reserves() internal view returns (uint256 rb, uint256 rq) {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        (rb, rq) = baseIsToken0 ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
    }
}
