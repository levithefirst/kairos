// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {RebalancingVault} from "../src/RebalancingVault.sol";
import {Vm} from "forge-std/Test.sol";
import {AbstractPayer} from "reactive-lib/base/AbstractPayer.sol";
import {AbstractCallback} from "reactive-lib/base/AbstractCallback.sol";
import {KairosFixture} from "./KairosFixture.sol";
import {KairosVault} from "../src/KairosVault.sol";
import {KairosMath} from "../src/lib/KairosMath.sol";

contract KairosVaultTest is KairosFixture {
    bytes32 internal constant ORIGIN = bytes32(uint256(0xabc));

    function _call(address injected) internal {
        vm.prank(address(proxy));
        vault.rebalance(injected, ORIGIN, 1, 0, 0);
    }

    function _skewOnly() internal {
        skewer.skew();
    }

    function _skipReason(Vm.Log[] memory logs) internal pure returns (string memory) {
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == RebalancingVault.RebalanceSkipped.selector) return abi.decode(logs[i].data, (string));
        }
        return "";
    }

    function _callRecorded() internal returns (Vm.Log[] memory) {
        vm.recordLogs();
        _call(address(reactive));
        return vm.getRecordedLogs();
    }

    // ---------------------------------------------------------------- 5. auth
    function test_rebalanceRejectsNonProxy() public {
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, address(this), address(proxy)));
        vault.rebalance(address(reactive), ORIGIN, 1, 0, 0);
    }

    function test_rebalanceRejectsWrongInjectedSender() public {
        vm.prank(address(proxy));
        vm.expectRevert(
            abi.encodeWithSelector(AbstractCallback.CallbackNotAuthorized.selector, address(0xBAD), address(reactive))
        );
        vault.rebalance(address(0xBAD), ORIGIN, 1, 0, 0);
    }

    function test_callbackSenderIsImmutableReactive() public view {
        assertEq(vault._CALLBACK_SENDER(), address(reactive));
        assertEq(address(vault._SERVICE_PROVIDER()), address(proxy));
    }

    // ---------------------------------------------------------------- 6. real fill
    struct Snap {
        uint256 b0;
        uint256 b1;
        uint112 r0;
        uint112 r1;
    }

    function _snap() internal view returns (Snap memory s) {
        (s.b0, s.b1) = _bal();
        (s.r0, s.r1) = _reserves();
    }

    function test_realFillMovesTokensThroughPair() public {
        _skewOnly();
        uint256 wBefore = _weight();
        assertFalse(KairosMath.inBand(wBefore, 5000, 150), "skew must push out of band");
        Snap memory before = _snap();
        (,,, uint256 minOut,) = vault.previewRebalance();

        Vm.Log[] memory logs = _callRecorded();

        Snap memory afterS = _snap();
        assertTrue(afterS.b0 != before.b0 && afterS.b1 != before.b1, "vault balances changed");
        assertTrue(afterS.r0 != before.r0 && afterS.r1 != before.r1, "pair reserves changed");
        assertEq(vault.rebalanceCount(), 1);
        assertTrue(KairosMath.inBand(_weight(), 5000, 150), "weight back in band");

        bool sawSwap;
        bool sawRebalanced;
        bytes32 swapTopic = keccak256("Swap(address,uint256,uint256,uint256,uint256,address)");
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter == address(pair) && logs[i].topics[0] == swapTopic) sawSwap = true;
            if (logs[i].topics[0] == RebalancingVault.Rebalanced.selector) {
                sawRebalanced = true;
                _checkRebalanced(logs[i].data, minOut, wBefore);
            }
        }
        assertTrue(sawSwap, "pair emitted Swap");
        assertTrue(sawRebalanced, "vault emitted Rebalanced");
        assertEq(logs[logs.length - 1].topics[0], RebalancingVault.Holdings.selector, "Holdings is last");
    }

    function _checkRebalanced(bytes memory data, uint256 minOut, uint256 wBefore) internal pure {
        (, bool sold0, uint256 amountIn, uint256 amountOut, uint256 wb, uint256 wa,) =
            abi.decode(data, (uint256, bool, uint256, uint256, uint256, uint256, uint256));
        assertGt(amountIn, 0);
        assertGe(amountOut, minOut, "amountOut >= minOut");
        assertEq(wb, wBefore);
        assertTrue(KairosMath.inBand(wa, 5000, 150));
        assertEq(sold0, wBefore > 5000, "sold the overweight token");
    }

    function test_realFillLandsNearTarget() public {
        _skewOnly();
        _call(address(reactive));
        uint256 w = _weight();
        uint256 diff = w > 5000 ? w - 5000 : 5000 - w;
        assertLe(diff, 2, "within 2 bps of target");
    }

    // ---------------------------------------------------------------- 7. skips never revert
    function test_skipInBand() public {
        Vm.Log[] memory logs = _callRecorded();
        assertEq(_skipReason(logs), "in-band");
        assertEq(vault.rebalanceCount(), 0);
    }

    function test_skipPaused() public {
        _skewOnly();
        vault.setPaused(true);
        assertEq(_skipReason(_callRecorded()), "paused");
    }

    function test_skipCooldown() public {
        _skewOnly();
        _call(address(reactive));
        assertEq(vault.rebalanceCount(), 1);
        vm.warp(block.timestamp + 10);
        _skewOnly();
        // cooldown is 3 s; we are 10 s later, so it executes. Now push again immediately.
        vm.warp(block.timestamp + 2);
        assertEq(_skipReason(_callRecorded()), "", "first after skew executes");
        assertEq(vault.rebalanceCount(), 2);
        vm.warp(block.timestamp + 10);
        _skewOnly();
        vm.warp(block.timestamp + 0);
        // Same second as the last rebalance + 0..2 s → cooldown
        uint256 last = vault.lastRebalanceAt();
        vm.warp(last + 2);
        assertEq(_skipReason(_callRecorded()), "cooldown", "t = last + 2 < last + 3");
        vm.warp(last + 3);
        assertEq(_skipReason(_callRecorded()), "", "t = last + 3 executes");
    }

    function test_skipSlippageWithManipulatedPool() public {
        // Fresh tiny pool where the vault's own trade has a large price impact.
        kETH.mint(address(this), 0); // no-op, keep nonce math simple
        RebalancingVault.Policy memory p = _vaultPolicy();
        p.maxSlippageBps = 50; // < 0.3% fee + impact on a thin pool
        vault.setPolicy(p);
        // Drain the pool's depth by removing liquidity is not possible without LP tokens, so instead
        // skew and then make the vault huge relative to the pool.
        _skewOnly();
        // A one-sided donation (direct transfer) makes the vault huge relative to the pool and far out of band.
        kETH.mint(address(vault), 2_000 ether);
        uint256 c = vault.rebalanceCount();
        assertEq(_skipReason(_callRecorded()), "slippage");
        assertEq(vault.rebalanceCount(), c, "no trade");
    }

    // ---------------------------------------------------------------- 8. size cap
    function test_sizeCapRespected() public {
        RebalancingVault.Policy memory p = _vaultPolicy();
        p.maxTradeBps = 100; // 1% of vault value per rebalance
        p.maxSlippageBps = 300;
        vault.setPolicy(p);
        _skewOnly();
        (bool sell0, uint256 amountIn,,, uint256 w) = vault.previewRebalance();
        (uint256 b0, uint256 b1) = _bal();
        (uint112 r0, uint112 r1) = _reserves();
        uint256 value = sell0 ? b0 + KairosMath.spotOut(b1, r1, r0) : b1 + KairosMath.spotOut(b0, r0, r1);
        assertEq(amountIn, (value * 100) / 10_000, "capped at 1% of value");
        _call(address(reactive));
        uint256 w2 = _weight();
        // moved toward target but (capped) not all the way
        uint256 d1 = w > 5000 ? w - 5000 : 5000 - w;
        uint256 d2 = w2 > 5000 ? w2 - 5000 : 5000 - w2;
        assertLt(d2, d1);
        assertGt(d2, 2);
    }

    // ---------------------------------------------------------------- owner + bounds
    function test_policyBounds() public {
        RebalancingVault.Policy memory p = _vaultPolicy();
        p.bandBps = 1001;
        vm.expectRevert(RebalancingVault.PolicyOutOfBounds.selector);
        vault.setPolicy(p);
        p.bandBps = 150;
        p.maxSlippageBps = 301;
        vm.expectRevert(RebalancingVault.PolicyOutOfBounds.selector);
        vault.setPolicy(p);
        p.maxSlippageBps = 100;
        p.cooldownSec = 3601;
        vm.expectRevert(RebalancingVault.PolicyOutOfBounds.selector);
        vault.setPolicy(p);
        vm.prank(address(0xBAD));
        vm.expectRevert();
        vault.setPolicy(_vaultPolicy());
    }

    function test_withdrawIsProRataAndEmitsHoldings() public {
        uint256 shares = vault.balanceOf(address(this));
        (uint256 b0, uint256 b1) = _bal();
        uint256 supply = vault.totalSupply();
        uint256 half = shares / 2;
        vm.expectEmit(false, false, false, true, address(vault));
        emit RebalancingVault.Holdings(b0 - (half * b0) / supply, b1 - (half * b1) / supply);
        (uint256 o0, uint256 o1) = vault.withdraw(half, 0, 0, address(this));
        assertEq(o0, (half * b0) / supply);
        assertEq(o1, (half * b1) / supply);
        assertEq(vault.balanceOf(address(this)), shares - half);
    }

    // ---------------------------------------------------------------- 12. coverDebt
    function test_coverDebtVault() public {
        vm.deal(address(vault), 0.02 ether);
        proxy.setDebt(address(vault), 0.005 ether);
        (uint256 bal, uint256 debt) = vault.reserveHealth();
        assertEq(bal, 0.02 ether);
        assertEq(debt, 0.005 ether);
        vm.prank(address(0xCAFE));
        vault.coverDebt();
        (bal, debt) = vault.reserveHealth();
        assertEq(debt, 0);
        assertEq(bal, 0.015 ether);
    }

    function test_receiveAcceptsReserves() public {
        (bool ok,) = address(vault).call{value: 1 ether}("");
        assertTrue(ok);
        assertEq(address(vault).balance, 1 ether);
    }
}
