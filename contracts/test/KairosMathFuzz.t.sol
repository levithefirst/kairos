// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Test} from "forge-std/Test.sol";
import {KairosMath} from "../src/lib/KairosMath.sol";

/// @dev External wrapper so reverts inside the internal library can be asserted with expectRevert.
contract MathHarness {
    function getAmountOut(uint256 a, uint256 rIn, uint256 rOut) external pure returns (uint256) {
        return KairosMath.getAmountOut(a, rIn, rOut);
    }

    function value0In1(uint256 b, uint256 r0, uint256 r1) external pure returns (uint256) {
        return KairosMath.value0In1(b, r0, r1);
    }

    function weight0Bps(uint256 b0, uint256 b1, uint256 r0, uint256 r1) external pure returns (uint256) {
        return KairosMath.weight0Bps(b0, b1, r0, r1);
    }

    function weightAfterWad(uint256 b0, uint256 b1, uint256 r0, uint256 r1, bool sell0, uint256 x)
        external
        pure
        returns (uint256)
    {
        return KairosMath.weightAfterWad(b0, b1, r0, r1, sell0, x);
    }

    function solve(uint256 b0, uint256 b1, uint256 r0, uint256 r1, uint256 t) external pure returns (bool, uint256) {
        return KairosMath.solveRebalance(b0, b1, r0, r1, t);
    }
}

/// @notice Property tests for the pure maths the vault and the Reactive contract both rely on.
contract KairosMathFuzzTest is Test {
    MathHarness internal h = new MathHarness();
    uint256 internal constant R_MAX = 1e30;

    // ------------------------------------------------------------------ getAmountOut
    function testFuzz_getAmountOut_neverDrainsReserve(uint256 a, uint256 rIn, uint256 rOut) public pure {
        a = bound(a, 0, R_MAX);
        rIn = bound(rIn, 1, R_MAX);
        rOut = bound(rOut, 1, R_MAX);
        assertLt(KairosMath.getAmountOut(a, rIn, rOut), rOut, "out < reserveOut");
    }

    function testFuzz_getAmountOut_keepsK(uint256 a, uint256 rIn, uint256 rOut) public pure {
        a = bound(a, 1, R_MAX);
        rIn = bound(rIn, 1, R_MAX);
        rOut = bound(rOut, 1, R_MAX);
        uint256 out = KairosMath.getAmountOut(a, rIn, rOut);
        // The pair's own check: (rIn*1000 + a*997) * (rOut - out) >= rIn*1000 * rOut
        assertGe((rIn * 1000 + a * 997) * (rOut - out), rIn * 1000 * rOut, "pair K check passes");
    }

    function testFuzz_getAmountOut_monotoneInInput(uint256 a, uint256 b, uint256 rIn, uint256 rOut) public pure {
        a = bound(a, 0, R_MAX);
        b = bound(b, a, R_MAX);
        rIn = bound(rIn, 1, R_MAX);
        rOut = bound(rOut, 1, R_MAX);
        assertLe(KairosMath.getAmountOut(a, rIn, rOut), KairosMath.getAmountOut(b, rIn, rOut));
    }

    function testFuzz_getAmountOut_neverBeatsSpot(uint256 a, uint256 rIn, uint256 rOut) public pure {
        a = bound(a, 0, R_MAX);
        rIn = bound(rIn, 1, R_MAX);
        rOut = bound(rOut, 1, R_MAX);
        assertLe(KairosMath.getAmountOut(a, rIn, rOut), KairosMath.spotOut(a, rIn, rOut), "fee + impact only cost");
    }

    function testFuzz_getAmountOut_zeroGuards(uint256 a, uint256 r) public pure {
        r = bound(r, 0, R_MAX);
        assertEq(KairosMath.getAmountOut(0, r, r), 0, "zero in");
        assertEq(KairosMath.getAmountOut(a % R_MAX, 0, r), 0, "zero reserveIn");
        assertEq(KairosMath.getAmountOut(a % R_MAX, r, 0), 0, "zero reserveOut");
    }

    function test_getAmountOut_maxUintInputOverflowsLoudly() public {
        vm.expectRevert();
        h.getAmountOut(type(uint256).max, 1e18, 1e18);
    }

    function test_getAmountOut_dustInputRoundsToZero() public pure {
        // 1 wei into a 1e18/1e18 pool: 997 * 1e18 / (1e21 + 997) = 0 (floors, never rounds up in the trader's favour).
        assertEq(KairosMath.getAmountOut(1, 1e18, 1e18), 0);
    }

    // ------------------------------------------------------------------ value + weight
    function testFuzz_weight_boundedAndConsistent(uint256 b0, uint256 b1, uint256 r0, uint256 r1) public pure {
        b0 = bound(b0, 0, R_MAX);
        b1 = bound(b1, 0, R_MAX);
        r0 = bound(r0, 1, R_MAX);
        r1 = bound(r1, 1, R_MAX);
        uint256 wBps = KairosMath.weight0Bps(b0, b1, r0, r1);
        uint256 wWad = KairosMath.weight0Wad(b0, b1, r0, r1);
        assertLe(wBps, 10_000, "bps <= 100%");
        assertLe(wWad, 1e18, "wad <= 100%");
        assertEq(wBps, wWad / 1e14, "bps is the floored wad");
    }

    function testFuzz_weight_extremes(uint256 b, uint256 r0, uint256 r1) public pure {
        b = bound(b, 1, R_MAX);
        r0 = bound(r0, 1, R_MAX);
        r1 = bound(r1, 1, R_MAX);
        assertEq(KairosMath.weight0Bps(0, b, r0, r1), 0, "all token1 is 0%");
        // all token0: 100% unless its value rounds to zero
        if (KairosMath.value0In1(b, r0, r1) > 0) assertEq(KairosMath.weight0Bps(b, 0, r0, r1), 10_000);
    }

    function testFuzz_weight_monotoneInToken0(uint256 b0, uint256 extra, uint256 b1, uint256 r0, uint256 r1)
        public
        pure
    {
        b0 = bound(b0, 0, R_MAX);
        extra = bound(extra, 0, R_MAX);
        b1 = bound(b1, 0, R_MAX);
        r0 = bound(r0, 1, R_MAX);
        r1 = bound(r1, 1, R_MAX);
        assertLe(KairosMath.weight0Wad(b0, b1, r0, r1), KairosMath.weight0Wad(b0 + extra, b1, r0, r1));
    }

    function testFuzz_weight_invariantToPoolScale(uint256 b0, uint256 b1, uint256 r0, uint256 r1, uint256 k) public pure {
        b0 = bound(b0, 1e6, 1e24);
        b1 = bound(b1, 1e6, 1e24);
        r0 = bound(r0, 1e6, 1e24);
        r1 = bound(r1, 1e6, 1e24);
        k = bound(k, 2, 1000);
        // Same price (r1 / r0), pool k times bigger: the vault's weight is identical (to 1 wad of rounding).
        uint256 a = KairosMath.weight0Wad(b0, b1, r0, r1);
        uint256 b = KairosMath.weight0Wad(b0, b1, r0 * k, r1 * k);
        assertApproxEqAbs(a, b, 1e12, "weight depends on price, not pool size");
    }

    function test_zeroReserves_valueAndWeightAreZero() public pure {
        assertEq(KairosMath.value0In1(1e18, 0, 5), 0);
        assertEq(KairosMath.weight0Bps(1e18, 0, 0, 0), 0);
        assertEq(KairosMath.weight0Wad(0, 0, 0, 0), 0);
        assertEq(KairosMath.totalValueIn1(1e18, 7, 0, 5), 7, "only token1 counts without a price");
    }

    function test_maxUintValueOverflowsLoudly() public {
        vm.expectRevert(); // mulDiv result does not fit 256 bits
        h.value0In1(type(uint256).max, 1, type(uint256).max);
    }

    // ------------------------------------------------------------------ inBand
    function testFuzz_inBand_matchesDefinition(uint256 w, uint256 t, uint256 band) public pure {
        w = bound(w, 0, 10_000);
        t = bound(t, 1000, 9000);
        band = bound(band, 50, 1000);
        uint256 d = w > t ? w - t : t - w;
        assertEq(KairosMath.inBand(w, t, band), d <= band);
    }

    function testFuzz_inBand_edgesInclusive(uint256 t, uint256 band) public pure {
        t = bound(t, 1100, 9000); // t - band - 1 must not underflow at band = 1000
        band = bound(band, 50, 1000);
        assertTrue(KairosMath.inBand(t + band, t, band), "upper edge");
        assertTrue(KairosMath.inBand(t - band, t, band), "lower edge");
        assertFalse(KairosMath.inBand(t + band + 1, t, band), "one bp above");
        assertFalse(KairosMath.inBand(t - band - 1, t, band), "one bp below");
    }

    function testFuzz_inBand_widerBandNeverShrinks(uint256 w, uint256 t, uint256 b1, uint256 b2) public pure {
        w = bound(w, 0, 10_000);
        t = bound(t, 1000, 9000);
        b1 = bound(b1, 50, 1000);
        b2 = bound(b2, b1, 1000);
        if (KairosMath.inBand(w, t, b1)) assertTrue(KairosMath.inBand(w, t, b2));
    }

    // ------------------------------------------------------------------ solveRebalance
    function _sane(uint256 b0, uint256 b1, uint256 r0, uint256 r1)
        internal
        pure
        returns (uint256, uint256, uint256, uint256)
    {
        r0 = bound(r0, 1e21, 1e27);
        r1 = bound(r1, 1e21, 1e27);
        b0 = bound(b0, 1e15, r0 / 5);
        b1 = bound(b1, 1e15, r1 / 5);
        return (b0, b1, r0, r1);
    }

    function testFuzz_solve_directionMatchesWeight(uint256 b0, uint256 b1, uint256 r0, uint256 r1, uint256 t) public pure {
        (b0, b1, r0, r1) = _sane(b0, b1, r0, r1);
        t = bound(t, 1000, 9000);
        uint256 w = KairosMath.weight0Wad(b0, b1, r0, r1);
        (bool sell0, uint256 x) = KairosMath.solveRebalance(b0, b1, r0, r1, t);
        if (w == t * 1e14) {
            assertEq(x, 0);
        } else {
            assertEq(sell0, w > t * 1e14, "sell the overweight token");
            assertLe(x, sell0 ? b0 : b1, "never sells more than it holds");
        }
    }

    function testFuzz_solve_neverOvershootsTarget(uint256 b0, uint256 b1, uint256 r0, uint256 r1, uint256 t) public pure {
        (b0, b1, r0, r1) = _sane(b0, b1, r0, r1);
        t = bound(t, 1000, 9000);
        uint256 tw = t * 1e14;
        (bool sell0, uint256 x) = KairosMath.solveRebalance(b0, b1, r0, r1, t);
        uint256 wAfter = KairosMath.weightAfterWad(b0, b1, r0, r1, sell0, x);
        if (sell0) assertGe(wAfter, tw, "sold token0 stops at or above target");
        else assertLe(wAfter, tw, "sold token1 stops at or below target");
    }

    function testFuzz_solve_atTargetDoesNothing(uint256 b0, uint256 r0, uint256 r1) public pure {
        r0 = bound(r0, 1e21, 1e27);
        r1 = r0; // price 1
        b0 = bound(b0, 1e15, r0 / 5);
        (bool sell0, uint256 x) = KairosMath.solveRebalance(b0, b0, r0, r1, 5000);
        assertEq(x, 0);
        assertFalse(sell0);
    }

    function testFuzz_weightAfter_moveTowardTargetIsMonotone(uint256 b0, uint256 b1, uint256 r0, uint256 r1, uint256 x1, uint256 x2)
        public
        pure
    {
        (b0, b1, r0, r1) = _sane(b0, b1, r0, r1);
        bool sell0 = KairosMath.weight0Wad(b0, b1, r0, r1) > 5e17;
        uint256 cap = sell0 ? b0 : b1;
        x1 = bound(x1, 0, cap);
        x2 = bound(x2, x1, cap);
        uint256 w1 = KairosMath.weightAfterWad(b0, b1, r0, r1, sell0, x1);
        uint256 w2 = KairosMath.weightAfterWad(b0, b1, r0, r1, sell0, x2);
        // selling token0 lowers the weight, selling token1 raises it; selling more goes further
        if (sell0) assertLe(w2, w1 + 1e6, "more sold, weight not higher"); else assertGe(w2 + 1e6, w1, "more sold, weight not lower");
    }

    function test_solve_allToken0_sellsToken0() public pure {
        (bool sell0, uint256 x) = KairosMath.solveRebalance(10e18, 0, 1_000e18, 3_000_000e18, 5000);
        assertTrue(sell0);
        assertGt(x, 0);
        assertLe(x, 10e18);
    }

    function test_solve_allToken1_buysToken0() public pure {
        (bool sell0, uint256 x) = KairosMath.solveRebalance(0, 30_000e18, 1_000e18, 3_000_000e18, 5000);
        assertFalse(sell0);
        assertGt(x, 0);
    }

    function test_solve_zeroReserves_returnsWithoutReverting() public pure {
        (, uint256 x) = KairosMath.solveRebalance(1e18, 1e18, 0, 0, 5000);
        // weight is 0 (no price), so it tries to sell token1; with no pool the trade pays nothing out.
        assertEq(KairosMath.getAmountOut(x, 0, 0), 0);
    }

    function test_solve_dustBalances() public pure {
        (, uint256 x) = KairosMath.solveRebalance(3, 1, 1_000e18, 3_000_000e18, 5000);
        assertLe(x, 3);
    }
}
