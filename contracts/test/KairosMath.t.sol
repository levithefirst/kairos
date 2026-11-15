// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Test} from "forge-std/Test.sol";
import {KairosMath} from "../src/lib/KairosMath.sol";

contract KairosMathTest is Test {
    function test_getAmountOutMatchesV2() public pure {
        // Classic V2 example: 1 in, 1000/1000 reserves → 0.996006981039903216
        assertEq(KairosMath.getAmountOut(1e18, 1000e18, 1000e18), 996006981039903216);
    }

    function test_weightAtPrice() public pure {
        // 10 kETH @ 3000 + 30_000 kUSD = 50%
        assertEq(KairosMath.weight0Bps(10e18, 30_000e18, 1_000e18, 3_000_000e18), 5000);
        assertEq(KairosMath.weight0Bps(0, 0, 1, 1), 0);
    }

    /// @dev Fuzz: random reserves/holdings/target. After the sized trade (with cap), the weight is within
    ///      band of the target, or the trade was capped (and moved toward the target).
    function testFuzz_solveConvergesOrCapped(
        uint256 b0,
        uint256 b1,
        uint256 r0,
        uint256 r1,
        uint256 target,
        uint256 capBps
    ) public pure {
        b0 = bound(b0, 1e15, 1e24);
        b1 = bound(b1, 1e15, 1e24);
        r0 = bound(r0, 1e20, 1e27);
        r1 = bound(r1, 1e20, 1e27);
        target = bound(target, 1000, 9000);
        capBps = bound(capBps, 100, 5000);
        // keep the vault small relative to the pool (<= 10% of each reserve), as in practice
        vm.assume(b0 * 10 <= r0 && KairosMath.value0In1(b1, r1, r0) * 10 <= r0);
        vm.assume(b1 * 10 <= r1);

        uint256 wBefore = KairosMath.weight0Wad(b0, b1, r0, r1);
        (bool sell0, uint256 x) = KairosMath.solveRebalance(b0, b1, r0, r1, target);
        uint256 value = sell0 ? b0 + KairosMath.spotOut(b1, r1, r0) : b1 + KairosMath.spotOut(b0, r0, r1);
        uint256 cap = (value * capBps) / 10_000;
        bool capped = x > cap;
        if (capped) x = cap;
        uint256 wAfter = KairosMath.weightAfterWad(b0, b1, r0, r1, sell0, x);
        uint256 tWad = target * 1e14;
        uint256 dBefore = wBefore > tWad ? wBefore - tWad : tWad - wBefore;
        uint256 dAfter = wAfter > tWad ? wAfter - tWad : tWad - wAfter;
        if (capped) {
            assertLe(dAfter, dBefore, "capped trade never moves away from target");
        } else {
            assertLe(dAfter, 150e14, "lands within band");
            assertLe(dAfter, 1e14, "lands within 1 bp");
        }
    }
}
