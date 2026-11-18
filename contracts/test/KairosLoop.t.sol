// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {RebalancingVault} from "../src/RebalancingVault.sol";
import {Vm, console2} from "forge-std/Test.sol";
import {KairosFixture} from "./KairosFixture.sol";
import {KairosVault} from "../src/KairosVault.sol";
import {KairosReactive} from "../src/KairosReactive.sol";
import {KairosMath} from "../src/lib/KairosMath.sol";

/// @notice End-to-end loop on one EVM: skew (origin) → react() (Lasna) → callback (Base) → logs back to react().
contract KairosLoopTest is KairosFixture {
    function _count(Vm.Log[] memory logs, bytes32 topic) internal pure returns (uint256 n) {
        for (uint256 i = 0; i < logs.length; i++) if (logs[i].topics.length > 0 && logs[i].topics[0] == topic) n++;
    }

    function test_fullLoop_realFill_andFeedbackGuard() public {
        uint256 originTx = _skewAndReact();
        assertEq(sys.cbCount(), 1, "one callback requested");
        assertTrue(reactive.pending());

        (uint256 b0, uint256 b1) = _bal();
        (Vm.Log[] memory cbLogs, uint256 gasUsed) = _deliverCallback(0);
        console2.log("rebalance() gas used:", gasUsed);
        assertLt(gasUsed, GAS_LIMIT - 130_000, "fits gas limit minus proxy overhead");

        (uint256 a0, uint256 a1) = _bal();
        assertTrue(a0 != b0 && a1 != b1, "tokens moved");
        assertEq(_count(cbLogs, RebalancingVault.Rebalanced.selector), 1);
        assertTrue(KairosMath.inBand(_weight(), 5000, 150));

        // The callback tx emits pair Sync BEFORE vault Holdings. Feed them back in that order.
        uint256 cbTx = _fakeTx();
        vm.warp(block.timestamp + 1);
        vm.recordLogs();
        _deliverAll(cbLogs, cbTx);
        Vm.Log[] memory reactLogs = vm.getRecordedLogs();

        assertEq(sys.cbCount(), 1, "feedback loop: no second request");
        assertFalse(reactive.pending(), "Holdings cleared pending");
        assertEq(_count(reactLogs, KairosReactive.RebalanceRequested.selector), 0);
        (uint256 m0, uint256 m1) = (reactive.bal0(), reactive.bal1());
        assertEq(m0, a0, "mirror updated");
        assertEq(m1, a1, "mirror updated");

        // Rebalanced carries the origin (skew) tx hash: the three legs are linkable.
        for (uint256 i = 0; i < cbLogs.length; i++) {
            if (cbLogs[i].topics[0] == RebalancingVault.Rebalanced.selector) {
                assertEq(cbLogs[i].topics[1], bytes32(originTx));
            }
        }
    }

    /// @dev Exactly the dangerous ordering: own-swap Sync arrives while pending, even after cooldown.
    function test_feedbackOrdering_syncBeforeHoldings_noSecondRequest() public {
        _skewAndReact();
        (Vm.Log[] memory cbLogs,) = _deliverCallback(0);
        uint256 cbTx = _fakeTx();
        // Deliver only the Sync first, 5 s later (cooldown 3 s already over): pending must block it.
        vm.warp(block.timestamp + 5);
        for (uint256 i = 0; i < cbLogs.length; i++) {
            if (cbLogs[i].emitter == address(pair) && uint256(cbLogs[i].topics[0]) == reactive.SYNC_TOPIC()) {
                vm.recordLogs();
                vm.prank(SYSTEM_ADDR);
                reactive.react(_record(cbLogs[i], cbTx, i));
                Vm.Log[] memory l = vm.getRecordedLogs();
                (uint8 code,) = abi.decode(l[0].data, (uint8, uint256));
                // Mirror is pre-swap, price is post-swap: either in band (0) or blocked by pending (1).
                assertTrue(code == 0 || code == 1, "never a request");
            }
        }
        assertEq(sys.cbCount(), 1);
    }

    function test_repeatedLoops_everySkewRebalances() public {
        for (uint256 k = 0; k < 8; k++) {
            vm.warp(block.timestamp + 12);
            _skewAndReact();
            assertEq(sys.cbCount(), k + 1, "each skew requests exactly one callback");
            (Vm.Log[] memory cbLogs,) = _deliverCallback(k);
            assertEq(_count(cbLogs, RebalancingVault.Rebalanced.selector), 1, "each callback swaps");
            vm.warp(block.timestamp + 1);
            _deliverAll(cbLogs, _fakeTx());
            assertTrue(KairosMath.inBand(_weight(), 5000, 150));
        }
        assertEq(vault.rebalanceCount(), 8);
        assertEq(sys.cbCount(), 8);
    }

    function test_skippedCallbackClearsPending() public {
        _skewAndReact();
        vault.setPaused(true);
        (Vm.Log[] memory cbLogs,) = _deliverCallback(0);
        assertEq(_count(cbLogs, RebalancingVault.RebalanceSkipped.selector), 1);
        assertTrue(reactive.pending());
        _deliverAll(cbLogs, _fakeTx());
        assertFalse(reactive.pending(), "RebalanceSkipped cleared pending");
    }
}
