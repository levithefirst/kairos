// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @title KairosMath
/// @notice Weight math, exact Uniswap V2 output math and rebalance sizing for a two-token vault.
/// @dev Prices are always implied by pair reserves: the price of token0 in token1 is r1 / r0.
///      Weights are the share of the vault's value held in token0. WAD weights (1e18 = 100%) are used for
///      search precision; basis-point weights (10_000 = 100%) are used for policy and events.
library KairosMath {
    uint256 internal constant BPS = 10_000;
    uint256 internal constant WAD = 1e18;
    /// @dev Upper bound on binary-search iterations (bounded gas, ~2^-48 relative resolution).
    uint256 internal constant MAX_ITERATIONS = 48;

    /// @notice Exact Uniswap V2 output for `amountIn` with the 0.3% fee (997/1000), as enforced by the pair.
    function getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut) internal pure returns (uint256) {
        if (amountIn == 0 || reserveIn == 0 || reserveOut == 0) return 0;
        uint256 amountInWithFee = amountIn * 997;
        return (amountInWithFee * reserveOut) / (reserveIn * 1000 + amountInWithFee);
    }

    /// @notice Value of `bal0` token0 expressed in token1 at spot price r1 / r0.
    function value0In1(uint256 bal0, uint256 r0, uint256 r1) internal pure returns (uint256) {
        if (r0 == 0) return 0;
        return Math.mulDiv(bal0, r1, r0);
    }

    /// @notice Total vault value in token1 units at spot.
    function totalValueIn1(uint256 bal0, uint256 bal1, uint256 r0, uint256 r1) internal pure returns (uint256) {
        return value0In1(bal0, r0, r1) + bal1;
    }

    /// @notice token0 value weight, WAD precision (1e18 = 100%).
    function weight0Wad(uint256 bal0, uint256 bal1, uint256 r0, uint256 r1) internal pure returns (uint256) {
        uint256 v0 = value0In1(bal0, r0, r1);
        uint256 total = v0 + bal1;
        if (total == 0) return 0;
        return Math.mulDiv(v0, WAD, total);
    }

    /// @notice token0 value weight in basis points (floored).
    function weight0Bps(uint256 bal0, uint256 bal1, uint256 r0, uint256 r1) internal pure returns (uint256) {
        uint256 v0 = value0In1(bal0, r0, r1);
        uint256 total = v0 + bal1;
        if (total == 0) return 0;
        return Math.mulDiv(v0, BPS, total);
    }

    /// @notice True when `weightBps` is within `target ± band` (edges inclusive).
    function inBand(uint256 weightBps, uint256 targetBps, uint256 bandBps) internal pure returns (bool) {
        uint256 diff = weightBps > targetBps ? weightBps - targetBps : targetBps - weightBps;
        return diff <= bandBps;
    }

    /// @notice Weight after selling `x` of token0 (sell0) or token1 (!sell0) into the pair, priced at the
    ///         post-trade spot of the pair. Accounts for the fee and the trade's own price impact.
    function weightAfterWad(uint256 bal0, uint256 bal1, uint256 r0, uint256 r1, bool sell0, uint256 x)
        internal
        pure
        returns (uint256)
    {
        if (sell0) {
            uint256 out = getAmountOut(x, r0, r1);
            return weight0Wad(bal0 - x, bal1 + out, r0 + x, r1 - out);
        } else {
            uint256 out = getAmountOut(x, r1, r0);
            return weight0Wad(bal0 + out, bal1 - x, r0 - out, r1 + x);
        }
    }

    /// @notice Sizes the trade that brings the vault's token0 weight to `targetBps`.
    /// @dev Binary search (≤ 48 iterations) over the amount of the overweight token to sell. The
    ///      post-trade weight is monotone in the amount sold, so the search converges. The result stops just
    ///      short of the target (never overshoots past it).
    /// @return sell0 True if token0 is overweight and should be sold.
    /// @return amountIn Amount of the sold token (before any cap).
    function solveRebalance(uint256 bal0, uint256 bal1, uint256 r0, uint256 r1, uint256 targetBps)
        internal
        pure
        returns (bool sell0, uint256 amountIn)
    {
        uint256 targetWad = targetBps * 1e14;
        uint256 w = weight0Wad(bal0, bal1, r0, r1);
        if (w == targetWad) return (false, 0);
        sell0 = w > targetWad;
        uint256 lo = 0;
        uint256 hi = sell0 ? bal0 : bal1;
        for (uint256 i = 0; i < MAX_ITERATIONS && lo + 1 < hi; ++i) {
            uint256 mid = (lo + hi) / 2;
            uint256 wm = weightAfterWad(bal0, bal1, r0, r1, sell0, mid);
            // Selling token0 lowers the weight; selling token1 raises it.
            bool notYet = sell0 ? wm > targetWad : wm < targetWad;
            if (notYet) lo = mid;
            else hi = mid;
        }
        amountIn = lo;
    }

    /// @notice Spot-implied output (no fee, no impact) for selling `amountIn` at r_out / r_in.
    function spotOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut) internal pure returns (uint256) {
        if (reserveIn == 0) return 0;
        return Math.mulDiv(amountIn, reserveOut, reserveIn);
    }
}
