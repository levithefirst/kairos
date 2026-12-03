// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {RebalancingVault} from "../src/RebalancingVault.sol";
import {KairosFixture} from "./KairosFixture.sol";
import {KairosMath} from "../src/lib/KairosMath.sol";

/// @notice Fuzz tests on the live vault + a real Uniswap v2 pair: the rebalance lands in band (or is capped and
///         moves toward the target), costs no more than fee + slippage, and the share maths never mints value.
contract KairosVaultFuzzTest is KairosFixture {
    bytes32 internal constant ORIGIN = bytes32(uint256(0xf00d));
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    /// @dev Vault value in token1 at the pair's CURRENT spot.
    function _valueNow() internal view returns (uint256) {
        (uint112 r0, uint112 r1) = _reserves();
        (uint256 b0, uint256 b1) = _bal();
        return KairosMath.totalValueIn1(b0, b1, r0, r1);
    }

    function _k() internal view returns (uint256) {
        (uint112 r0, uint112 r1) = _reserves();
        return uint256(r0) * r1;
    }

    /// @dev External market move: sell `amt` of kETH (or kUSD) into the pair from a funded trader.
    function _marketMove(bool sellEth, uint256 amt) internal {
        DemoTokenLike t = DemoTokenLike(address(sellEth ? kETH : kUSD));
        t.mint(address(pair), amt);
        (uint112 r0, uint112 r1) = _reserves();
        bool ethIn0 = ethIs0;
        // in-token reserve / out-token reserve
        bool in0 = sellEth ? ethIn0 : !ethIn0;
        (uint256 rIn, uint256 rOut) = in0 ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        uint256 out = KairosMath.getAmountOut(amt, rIn, rOut);
        if (out == 0) return;
        if (in0) pair.swap(0, out, address(0xdead1), "");
        else pair.swap(out, 0, address(0xdead1), "");
    }

    function _setPolicy(uint16 t, uint16 band, uint16 slip, uint16 maxTrade) internal {
        vault.setPolicy(
            RebalancingVault.Policy({
                targetWeightBps: t, bandBps: band, maxSlippageBps: slip, maxTradeBps: maxTrade, cooldownSec: 0
            })
        );
    }

    // ------------------------------------------------------------------ rebalance outcome
    function testFuzz_rebalance_landsInBandOrMovesTowardTarget(uint256 move, bool sellEth, uint256 target, uint256 band)
        public
    {
        move = bound(move, 5e18, 400e18); // up to 40% of the ETH reserve
        target = bound(target, 2000, 8000);
        band = bound(band, 50, 500);
        _setPolicy(uint16(target), uint16(band), 300, 5000);
        _marketMove(sellEth, sellEth ? move : move * 3000);

        uint256 wBefore = _weight();
        uint256 dBefore = wBefore > target ? wBefore - target : target - wBefore;
        vm.prank(address(proxy));
        vault.rebalance(address(reactive), ORIGIN, 1, 0, 0);
        uint256 wAfter = _weight();
        uint256 dAfter = wAfter > target ? wAfter - target : target - wAfter;

        assertLe(dAfter, dBefore > band ? dBefore : band, "never further from target than before (or inside band)");
        if (vault.rebalanceCount() == 1) assertLe(dAfter, band, "an uncapped rebalance lands in band");
    }

    function testFuzz_rebalance_costsNoMoreThanSlippage(uint256 move, bool sellEth) public {
        move = bound(move, 10e18, 300e18);
        _marketMove(sellEth, sellEth ? move : move * 3000);
        uint256 valueBefore = _valueNow();
        (,,, uint256 minOut, uint256 w) = vault.previewRebalance();
        vm.prank(address(proxy));
        vault.rebalance(address(reactive), ORIGIN, 1, 0, 0);
        if (vault.rebalanceCount() == 0) return; // skipped (in band, slippage, ...) = vault untouched
        assertGt(w, 0);
        assertGt(minOut, 0);
        // Value is measured at the post-trade spot, so it bakes in fee + price impact. Allow fee + impact of the
        // traded slice: at most maxSlippage (1%) of the traded value, plus the 0.3% fee, of the vault value.
        uint256 valueAfter = _valueNow();
        assertGe(valueAfter + (valueBefore * 125) / 10_000, valueBefore, "loss bounded by fee + slippage on the trade");
    }

    function testFuzz_rebalance_pairKNeverShrinks(uint256 move, bool sellEth) public {
        move = bound(move, 10e18, 300e18);
        _marketMove(sellEth, sellEth ? move : move * 3000);
        uint256 k0 = _k();
        vm.prank(address(proxy));
        vault.rebalance(address(reactive), ORIGIN, 1, 0, 0);
        assertGe(_k(), k0, "fees grow the pool");
    }

    function testFuzz_rebalance_tinyMovesInsideBandAreSkipped(uint256 move) public {
        move = bound(move, 1, 2e18); // <0.2% of the pool
        _marketMove(true, move);
        if (KairosMath.inBand(_weight(), 5000, 150)) {
            vm.prank(address(proxy));
            vault.rebalance(address(reactive), ORIGIN, 1, 0, 0);
            assertEq(vault.rebalanceCount(), 0, "in band: no trade");
        }
    }

    function testFuzz_rebalance_secondCallIsAlwaysANoOp(uint256 move, bool sellEth) public {
        move = bound(move, 20e18, 300e18);
        _marketMove(sellEth, sellEth ? move : move * 3000);
        vm.prank(address(proxy));
        vault.rebalance(address(reactive), ORIGIN, 1, 0, 0);
        uint256 count = vault.rebalanceCount();
        (uint256 b0, uint256 b1) = _bal();
        bool inBand = KairosMath.inBand(_weight(), 5000, 150);
        vm.warp(block.timestamp + 10);
        vm.prank(address(proxy));
        vault.rebalance(address(reactive), ORIGIN, 1, 0, 0); // replay of the same origin
        (uint256 a0, uint256 a1) = _bal();
        if (inBand) {
            // Replay after the vault is back in band never trades.
            assertEq(vault.rebalanceCount(), count, "replay is a no-op");
            assertEq(a0, b0);
            assertEq(a1, b1);
        } else {
            // First one was capped by maxTradeBps: a second may continue toward the target, but only once.
            assertLe(vault.rebalanceCount(), count + 1);
        }
    }

    // ------------------------------------------------------------------ shares
    function testFuzz_deposit_neverMintsMoreThanProRata(uint256 a0, uint256 a1) public {
        a0 = bound(a0, 1e6, 1e24);
        a1 = bound(a1, 1e6, 1e27);
        kETH.mint(alice, 1e24);
        kUSD.mint(alice, 1e27);
        (uint256 b0, uint256 b1) = _bal();
        uint256 supply = vault.totalSupply();
        uint256 in0 = _amt0(a0, a1);
        uint256 in1 = _amt1(a0, a1);
        vm.startPrank(alice);
        kETH.approve(address(vault), type(uint256).max);
        kUSD.approve(address(vault), type(uint256).max);
        (uint256 shares, uint256 used0, uint256 used1) = vault.deposit(in0, in1, 0, alice);
        vm.stopPrank();
        // shares * balance <= used * supply  → she pays at least her pro-rata cost (rounded in the vault's favour)
        assertGe(used0 * supply, shares * b0, "token0 paid >= pro rata");
        assertGe(used1 * supply, shares * b1, "token1 paid >= pro rata");
        assertLe(used0, in0);
        assertLe(used1, in1);
    }

    function testFuzz_shareValue_neverFallsAcrossDepositAndWithdraw(uint256 d, uint256 w) public {
        d = bound(d, 1e6, 5e18);
        kETH.mint(alice, 100e18);
        kUSD.mint(alice, 300_000e18);
        vm.startPrank(alice);
        kETH.approve(address(vault), type(uint256).max);
        kUSD.approve(address(vault), type(uint256).max);
        (uint256 b0, uint256 b1) = _bal();
        uint256 supply0 = vault.totalSupply();
        (uint256 sh,,) = vault.deposit(_amt0(d, d * 3000), _amt1(d, d * 3000), 0, alice);
        (uint256 c0, uint256 c1) = _bal();
        uint256 supply1 = vault.totalSupply();
        assertGe(c0 * supply0, b0 * supply1, "token0 per share did not drop on deposit");
        assertGe(c1 * supply0, b1 * supply1, "token1 per share did not drop on deposit");
        w = bound(w, 1, sh);
        vault.withdraw(w, 0, 0, alice);
        (uint256 e0, uint256 e1) = _bal();
        uint256 supply2 = vault.totalSupply();
        assertGe(e0 * supply1, c0 * supply2, "token0 per share did not drop on withdraw");
        assertGe(e1 * supply1, c1 * supply2, "token1 per share did not drop on withdraw");
        vm.stopPrank();
    }

    function testFuzz_withdraw_payoutNeverExceedsProRata(uint256 shares) public {
        uint256 mine = vault.balanceOf(address(this));
        shares = bound(shares, 1, mine);
        (uint256 b0, uint256 b1) = _bal();
        uint256 supply = vault.totalSupply();
        (uint256 o0, uint256 o1) = vault.withdraw(shares, 0, 0, address(this));
        assertLe(o0, (b0 * shares) / supply);
        assertLe(o1, (b1 * shares) / supply);
    }

    function testFuzz_depositAndWithdrawNeverLeavesVaultInsolvent(uint256 d1, uint256 d2, uint256 f) public {
        d1 = bound(d1, 1e9, 20e18);
        d2 = bound(d2, 1e9, 20e18);
        f = bound(f, 1, 10_000);
        kETH.mint(alice, 100e18);
        kUSD.mint(alice, 300_000e18);
        kETH.mint(bob, 100e18);
        kUSD.mint(bob, 300_000e18);
        vm.startPrank(alice);
        kETH.approve(address(vault), type(uint256).max);
        kUSD.approve(address(vault), type(uint256).max);
        (uint256 sa,,) = vault.deposit(_amt0(d1, d1 * 3000), _amt1(d1, d1 * 3000), 0, alice);
        vm.stopPrank();
        vm.startPrank(bob);
        kETH.approve(address(vault), type(uint256).max);
        kUSD.approve(address(vault), type(uint256).max);
        (uint256 sb,,) = vault.deposit(_amt0(d2, d2 * 3000), _amt1(d2, d2 * 3000), 0, bob);
        vm.stopPrank();
        vm.prank(alice);
        vault.withdraw((sa * f) / 10_000 == 0 ? 1 : (sa * f) / 10_000, 0, 0, alice);
        vm.prank(bob);
        vault.withdraw(sb, 0, 0, bob);
        (uint256 b0, uint256 b1) = _bal();
        // the dead-address shares still own a slice: the vault is never emptied
        assertGt(vault.balanceOf(address(0x000000000000000000000000000000000000dEaD)), 0);
        assertGt(b0 + b1, 0);
        assertGe(vault.totalSupply(), vault.MINIMUM_SHARES());
    }

    // ------------------------------------------------------------------ policy bounds
    function testFuzz_setPolicy_acceptsInBoundsRejectsOutOfBounds(
        uint16 t,
        uint16 band,
        uint16 slip,
        uint16 maxTrade,
        uint32 cd
    ) public {
        bool ok = t >= 1000 && t <= 9000 && band >= 50 && band <= 1000 && slip <= 300 && maxTrade >= 100
            && maxTrade <= 5000 && cd <= 3600;
        RebalancingVault.Policy memory p = RebalancingVault.Policy(t, band, slip, maxTrade, cd);
        if (!ok) vm.expectRevert(RebalancingVault.PolicyOutOfBounds.selector);
        vault.setPolicy(p);
        if (ok) {
            (uint16 t2, uint16 b2, uint16 s2, uint16 m2, uint32 c2) = vault.policy();
            assertEq(t2, t);
            assertEq(b2, band);
            assertEq(s2, slip);
            assertEq(m2, maxTrade);
            assertEq(c2, cd);
        }
    }

    function testFuzz_ownerOnly_policyPauseAndNative(address caller) public {
        vm.assume(caller != address(this) && caller != address(0));
        vm.startPrank(caller);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, caller));
        vault.setPaused(true);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, caller));
        vault.setTargetAndBand(5000, 150);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, caller));
        vault.withdrawNative(payable(caller), 0);
        vm.stopPrank();
        assertFalse(vault.paused());
    }

    function testFuzz_rebalance_rejectsEveryNonProxyCaller(address caller, address injected, bytes32 origin) public {
        vm.assume(caller != address(proxy));
        vm.prank(caller);
        vm.expectRevert();
        vault.rebalance(injected, origin, 1, 0, 0);
    }

    function testFuzz_rebalance_rejectsEveryWrongInjectedSender(address injected, bytes32 origin) public {
        vm.assume(injected != address(reactive));
        vm.prank(address(proxy));
        vm.expectRevert();
        vault.rebalance(injected, origin, 1, 0, 0);
        assertEq(vault.rebalanceCount(), 0);
    }
}

interface DemoTokenLike {
    function mint(address to, uint256 amount) external;
}
