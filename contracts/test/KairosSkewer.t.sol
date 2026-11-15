// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {KairosFixture} from "./KairosFixture.sol";
import {KairosSkewer} from "../src/KairosSkewer.sol";
import {KairosMath} from "../src/lib/KairosMath.sol";

contract KairosSkewerTest is KairosFixture {
    function test_anchorIsInitialPrice() public view {
        assertEq(skewer.anchorPriceWad(), 3000e18);
    }

    function test_alternatesAroundAnchor() public {
        uint256 anchor = skewer.anchorPriceWad();
        bool lastDown;
        for (uint256 i = 0; i < 10; i++) {
            (bool down,) = skewer.skew();
            uint256 p = skewer.spotPriceWad();
            if (i > 0) assertTrue(down != lastDown, "alternates");
            if (down) {
                assertApproxEqRel(p, (anchor * 9200) / 10_000, 0.004e18, "down to anchor*(1-8%)");
            } else {
                assertApproxEqRel(p, (anchor * 10_800) / 10_000, 0.004e18, "up to anchor*(1+8%)");
            }
            lastDown = down;
            vm.warp(block.timestamp + 10);
        }
    }

    function test_respectsTimestampCooldown() public {
        skewer.skew();
        uint256 next = skewer.nextSkewAt();
        assertEq(next, block.timestamp + 10);
        vm.warp(next - 1);
        vm.expectRevert(abi.encodeWithSelector(KairosSkewer.TooEarly.selector, next, next - 1));
        skewer.skew();
        assertEq(skewer.secondsUntilNextSkew(), 1);
        vm.warp(next);
        skewer.skew(); // exactly at the boundary
        // Block number is irrelevant: many blocks, same second → still too early.
        vm.roll(block.number + 1000);
        vm.expectRevert();
        skewer.skew();
    }

    function test_permissionless() public {
        vm.prank(address(0x1234));
        skewer.skew();
        assertEq(skewer.skewCount(), 1);
    }

    /// @dev A 50/50 vault breaches ±1.5 pp after every skew, including after rebalancing in between.
    function test_vaultBreachesBandAfterEverySkew() public {
        for (uint256 i = 0; i < 10; i++) {
            skewer.skew();
            uint256 w = _weight();
            uint256 d = w > 5000 ? w - 5000 : 5000 - w;
            assertGt(d, 150, "outside band after skew");
            vm.prank(address(proxy));
            vault.rebalance(address(reactive), bytes32(i), 0, 0, 0);
            assertTrue(KairosMath.inBand(_weight(), 5000, 150), "back in band");
            vm.warp(block.timestamp + 10);
        }
    }

    function test_mintsOnlyShortfall() public {
        skewer.skew(); // down: mints kETH, receives kUSD
        vm.warp(block.timestamp + 10);
        uint256 usdSupply = kUSD.totalSupply();
        uint256 usdHeld = kUSD.balanceOf(address(skewer));
        (, uint256 amountIn) = skewer.skew(); // up: spends held kUSD first
        uint256 minted = kUSD.totalSupply() - usdSupply;
        assertEq(minted, amountIn > usdHeld ? amountIn - usdHeld : 0);
    }
}
