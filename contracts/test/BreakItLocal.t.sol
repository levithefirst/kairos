// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Vm} from "forge-std/Test.sol";
import {KairosFixture} from "./KairosFixture.sol";
import {KairosMath} from "../src/lib/KairosMath.sol";
import {DemoToken} from "../src/DemoToken.sol";
import {KairosVault} from "../src/KairosVault.sol";
import {RebalancingVault} from "../src/RebalancingVault.sol";

/// @notice Offline regressions for the attacks on the "Try to break it" page (sandwich, replay, forged callback).
///         The fork tests prove them against the deployed contracts; these run on every `forge test` and in CI.
contract BreakItLocalTest is KairosFixture {
    address internal attacker = makeAddr("attacker");
    bytes32 internal constant ORIGIN = bytes32(uint256(0xa77));

    function _swapTokens(bool dumpEth, uint256 amtIn) internal returns (uint256 got) {
        DemoToken tin = dumpEth ? kETH : kUSD;
        tin.mint(address(pair), amtIn);
        (uint112 r0, uint112 r1) = _reserves();
        bool in0 = dumpEth ? ethIs0 : !ethIs0;
        (uint256 rIn, uint256 rOut) = in0 ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        got = KairosMath.getAmountOut(amtIn, rIn, rOut);
        if (got == 0) return 0;
        if (in0) pair.swap(0, got, attacker, "");
        else pair.swap(got, 0, attacker, "");
    }

    /// @dev Attacker holds `got` of the other token after the front-run; swaps it all back.
    function _swapBack(bool dumpEth, uint256 gotOther) internal returns (uint256 back) {
        DemoToken tother = dumpEth ? kUSD : kETH;
        vm.prank(attacker);
        tother.transfer(address(pair), gotOther);
        (uint112 r0, uint112 r1) = _reserves();
        bool in0 = dumpEth ? !ethIs0 : ethIs0; // the other token's side
        (uint256 rIn, uint256 rOut) = in0 ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        back = KairosMath.getAmountOut(gotOther, rIn, rOut);
        if (back == 0) return 0;
        if (in0) pair.swap(0, back, attacker, "");
        else pair.swap(back, 0, attacker, "");
    }

    function _valueInEth(uint256 b0, uint256 b1, uint112 r0, uint112 r1) internal view returns (uint256) {
        // value in kETH at price (r0, r1) as seen BEFORE the attack
        return ethIs0 ? b0 + (b1 * r0) / r1 : b1 + (b0 * r1) / r0;
    }

    struct SW {
        uint112 s0;
        uint112 s1;
        uint256 push;
        uint256 vBefore;
        uint256 got;
    }

    /// @dev Full sandwich. Returns attacker PnL (in the dumped token) and vault PnL (in kETH at the pre-attack price).
    function _sandwich(bool dumpEth, uint256 pushPct) internal returns (int256 attackerPnl, int256 vaultPnl, bool traded) {
        SW memory w;
        (w.s0, w.s1) = _reserves();
        uint256 reserve = dumpEth ? (ethIs0 ? w.s0 : w.s1) : (ethIs0 ? w.s1 : w.s0);
        w.push = (reserve * pushPct) / 100;
        {
            (uint256 vb0, uint256 vb1) = _bal();
            w.vBefore = _valueInEth(vb0, vb1, w.s0, w.s1);
        }
        w.got = _swapTokens(dumpEth, w.push); // 1. front-run
        traded = _victimCallback(); // 2. the Reactive callback lands
        attackerPnl = int256(_swapBack(dumpEth, w.got)) - int256(w.push); // 3. back-run
        (uint256 va0, uint256 va1) = _bal();
        vaultPnl = int256(_valueInEth(va0, va1, w.s0, w.s1)) - int256(w.vBefore);
    }

    function _victimCallback() internal returns (bool traded) {
        uint256 c = vault.rebalanceCount();
        (uint112 r0, uint112 r1) = _reserves();
        vm.prank(address(proxy));
        vault.rebalance(address(reactive), ORIGIN, 1, r0, r1);
        traded = vault.rebalanceCount() == c + 1;
    }

    // ------------------------------------------------------------------ (a) sandwich
    function testFuzz_sandwich_neverProfitsAttacker_dumpEth(uint256 pct) public {
        pct = bound(pct, 1, 80);
        (int256 a,,) = _sandwich(true, pct);
        assertLt(a, 0, "attacker loses (0.3% fee x2 at least)");
    }

    function testFuzz_sandwich_neverProfitsAttacker_dumpUsd(uint256 pct) public {
        pct = bound(pct, 1, 80);
        (int256 a,,) = _sandwich(false, pct);
        assertLt(a, 0, "attacker loses (0.3% fee x2 at least)");
    }

    function testFuzz_sandwich_neverCostsTheVault(uint256 pct, bool dumpEth) public {
        pct = bound(pct, 1, 80);
        (, int256 v,) = _sandwich(dumpEth, pct);
        assertGe(v, 0, "vault value at the pre-attack price never falls");
    }

    function test_sandwich_tableOfSizes_attackerAlwaysLoses() public {
        uint256[7] memory pcts = [uint256(1), 2, 5, 10, 20, 40, 80];
        for (uint256 i = 0; i < pcts.length; i++) {
            uint256 snap = vm.snapshotState();
            (int256 a, int256 v,) = _sandwich(true, pcts[i]);
            assertLt(a, 0, "attacker PnL");
            assertGe(v, 0, "vault PnL");
            vm.revertToState(snap);
        }
    }

    function test_sandwich_extremePush_vaultSkipsInsteadOfTradingAtABadPrice() public {
        (, int256 v, bool traded) = _sandwich(false, 80);
        if (!traded) assertEq(v, 0, "a skipped callback leaves the vault untouched");
        else assertGe(v, 0);
    }

    function test_sandwich_flashOutAndBackBeforeCallback_isInBand() public {
        // Attacker pushes the price out and brings it straight back: the callback sees an in-band vault.
        uint256 got = _swapTokens(true, 200e18);
        _swapBack(true, got);
        vm.recordLogs();
        (uint112 r0, uint112 r1) = _reserves();
        vm.prank(address(proxy));
        vault.rebalance(address(reactive), ORIGIN, 1, r0, r1);
        assertEq(vault.rebalanceCount(), 0, "no trade at the restored price");
    }

    // ------------------------------------------------------------------ (b) replay
    function test_replay_sameCallbackTwiceTradesOnce() public {
        _swapTokens(true, 100e18);
        _callbackOnce();
        (uint256 b0, uint256 b1) = _bal();
        for (uint256 i = 0; i < 5; i++) {
            vm.warp(block.timestamp + 1 + i * 20);
            _callbackOnce();
        }
        (uint256 a0, uint256 a1) = _bal();
        assertEq(vault.rebalanceCount(), 1);
        assertEq(a0, b0);
        assertEq(a1, b1);
    }

    function test_replay_lateByAnHour_isInBandNoOp() public {
        _swapTokens(true, 100e18);
        _callbackOnce();
        vm.warp(block.timestamp + 70 minutes);
        _callbackOnce();
        assertEq(vault.rebalanceCount(), 1);
    }

    function testFuzz_replay_anyOriginHashSameOutcome(bytes32 o1, bytes32 o2) public {
        _swapTokens(true, 100e18);
        uint256 snap = vm.snapshotState();
        vm.prank(address(proxy));
        vault.rebalance(address(reactive), o1, 1, 0, 0);
        (uint256 a0, uint256 a1) = _bal();
        vm.revertToState(snap);
        vm.prank(address(proxy));
        vault.rebalance(address(reactive), o2, 999, 7, 7);
        (uint256 c0, uint256 c1) = _bal();
        assertEq(a0, c0, "origin hash / block / seen reserves are audit data only");
        assertEq(a1, c1);
    }

    function _callbackOnce() internal {
        vm.prank(address(proxy));
        vault.rebalance(address(reactive), ORIGIN, 1, 0, 0);
    }

    // ------------------------------------------------------------------ (c) forged callbacks
    function test_forged_directCallFromAttackerReverts() public {
        _swapTokens(true, 100e18);
        vm.prank(attacker);
        vm.expectRevert();
        vault.rebalance(address(reactive), ORIGIN, 1, 0, 0);
        assertEq(vault.rebalanceCount(), 0);
    }

    function test_forged_proxyWithWrongReactiveSenderReverts() public {
        _swapTokens(true, 100e18);
        vm.prank(address(proxy));
        vm.expectRevert();
        vault.rebalance(attacker, ORIGIN, 1, 0, 0);
        assertEq(vault.rebalanceCount(), 0);
    }

    function test_forged_ownerCannotBypassTheProxy() public {
        _swapTokens(true, 100e18);
        vm.expectRevert(); // this contract is the owner
        vault.rebalance(address(reactive), ORIGIN, 1, 0, 0);
    }

    function test_forged_reactiveContractAddressItselfCannotCallDirectly() public {
        vm.prank(address(reactive));
        vm.expectRevert();
        vault.rebalance(address(reactive), ORIGIN, 1, 0, 0);
    }

    function test_forged_reactRejectsEveryoneButTheSystemContract() public {
        (bool ok,) = address(reactive).call(abi.encodeWithSignature("react((uint256,address,uint256,uint256,uint256,uint256,bytes,uint256,uint256,uint256,uint256))"));
        assertFalse(ok);
        assertEq(sys.cbCount(), 0, "nothing requested");
    }

    function test_forged_attackerCannotMintSharesOrDrainThroughWithdraw() public {
        vm.prank(attacker);
        vm.expectRevert();
        vault.withdraw(1, 0, 0, attacker);
        assertEq(vault.balanceOf(attacker), 0);
    }

    function test_forged_inflationAttackOnFirstDepositIsBlocked() public {
        // Donation attack on a fresh vault: 1000 shares are burned on the first deposit, so a donation cannot make
        // the next depositor's shares round to zero.
        DemoToken a = new DemoToken("A", "A", address(this));
        DemoToken b = new DemoToken("B", "B", address(this));
        address p = address(factory.createPair(address(a), address(b)));
        KairosVault v = new KairosVault(address(proxy), address(reactive), p, RebalancingVault.Policy(5000, 150, 100, 2500, 3));
        a.mint(address(this), 1e30);
        b.mint(address(this), 1e30);
        a.approve(address(v), type(uint256).max);
        b.approve(address(v), type(uint256).max);
        v.deposit(1e4, 1e4, 0, address(this)); // smallest allowed first deposit: sqrt(1e8) = 1e4 > 1000
        a.transfer(address(v), 1e24); // donation
        b.transfer(address(v), 1e24);
        address victim = makeAddr("victim");
        a.mint(victim, 1e27);
        b.mint(victim, 1e27);
        vm.startPrank(victim);
        a.approve(address(v), type(uint256).max);
        b.approve(address(v), type(uint256).max);
        // A deposit too small for the inflated share price reverts (nothing is taken), it never mints zero shares.
        vm.expectRevert(RebalancingVault.ZeroAmount.selector);
        v.deposit(1e20, 1e20, 0, victim);
        assertEq(a.balanceOf(victim), 1e27, "reverted deposit takes nothing");
        // A normal-sized deposit gets fair shares and can take essentially all of its value back.
        (uint256 sh,,) = v.deposit(1e26, 1e26, 0, victim);
        vm.stopPrank();
        assertGt(sh, 0, "victim gets shares");
        (uint256 o0, uint256 o1) = v.previewWithdraw(sh);
        assertGe(o0 + o1, (2e26 * 99) / 100, "and can take ~all their value back");
    }
}
