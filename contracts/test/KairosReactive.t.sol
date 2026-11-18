// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {RebalancingVault} from "../src/RebalancingVault.sol";
import {Vm} from "forge-std/Test.sol";
import {IReactive} from "reactive-lib/interfaces/IReactive.sol";
import {AbstractPayer} from "reactive-lib/base/AbstractPayer.sol";
import {KairosFixture} from "./KairosFixture.sol";
import {KairosReactive} from "../src/KairosReactive.sol";
import {KairosVault} from "../src/KairosVault.sol";
import {MockSystem} from "./mocks/MockSystem.sol";

contract KairosReactiveTest is KairosFixture {
    uint256 internal constant REACTIVE_IGNORE = 0xa65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad; // kairos:allow-hex (public REACTIVE_IGNORE)

    // ---------------------------------------------------------------- 1. subscriptions
    function test_constructorSubscriptions() public view {
        assertEq(sys.subCount(), 4);
        assertEq(reactive.SYNC_TOPIC(), 0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1); // kairos:allow-hex (Sync topic0)

        MockSystem.Sub memory s0 = sys.sub(0);
        assertEq(s0.subscriber, address(reactive));
        assertEq(s0.chainId, 84532);
        assertEq(s0.contractAddr, address(pair));
        assertEq(s0.topic0, uint256(keccak256("Sync(uint112,uint112)")));
        assertEq(s0.topic1, REACTIVE_IGNORE);
        assertEq(s0.topic2, REACTIVE_IGNORE);
        assertEq(s0.topic3, REACTIVE_IGNORE);

        MockSystem.Sub memory s1 = sys.sub(1);
        assertEq(s1.chainId, 84532);
        assertEq(s1.contractAddr, address(vault));
        assertEq(s1.topic0, uint256(RebalancingVault.Holdings.selector));

        MockSystem.Sub memory s2 = sys.sub(2);
        assertEq(s2.chainId, 84532);
        assertEq(s2.contractAddr, address(vault));
        assertEq(s2.topic0, uint256(RebalancingVault.RebalanceSkipped.selector));

        MockSystem.Sub memory s3 = sys.sub(3);
        assertEq(s3.chainId, 84532);
        assertEq(s3.contractAddr, address(vault));
        assertEq(s3.topic0, uint256(RebalancingVault.PolicyUpdated.selector), "vault policy is mirrored");
        assertEq(reactive.POLICY_TOPIC(), uint256(RebalancingVault.PolicyUpdated.selector));
    }

    // ---------------------------------------------------------------- 2. onlySystem
    function test_reactRejectsNonSystem() public {
        IReactive.LogRecord memory r;
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, address(this), SYSTEM_ADDR));
        reactive.react(r);

        vm.prank(address(0xBEEF));
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, address(0xBEEF), SYSTEM_ADDR));
        reactive.react(r);
    }

    // ---------------------------------------------------------------- 3. policy table
    /// @dev Sets the mirror so that, at price 1 (r0 == r1), the token0 weight is exactly `w` bps.
    function _mirror(uint256 w) internal {
        IReactive.LogRecord memory r;
        r.chainId = DEST_CHAIN;
        r.contractAddress = address(vault);
        r.topic0 = reactive.HOLDINGS_TOPIC();
        r.data = abi.encode(w * 1e18, (10_000 - w) * 1e18);
        r.opCode = 1;
        vm.prank(SYSTEM_ADDR);
        reactive.react(r);
    }

    function _sync(uint256 txh) internal returns (Vm.Log[] memory) {
        IReactive.LogRecord memory r;
        r.chainId = DEST_CHAIN;
        r.contractAddress = address(pair);
        r.topic0 = reactive.SYNC_TOPIC();
        r.data = abi.encode(uint112(1e24), uint112(1e24));
        r.opCode = 1;
        r.txHash = txh;
        r.blockNumber = 123;
        vm.recordLogs();
        vm.prank(SYSTEM_ADDR);
        reactive.react(r);
        return vm.getRecordedLogs();
    }

    function _code(uint256 w) internal returns (uint8 code) {
        _mirror(w);
        (code,) = reactive.previewDecision(1e24, 1e24);
    }

    function test_policyTable_bandEdges() public {
        // target 5000, band 150: [4850, 5150] is in band (inclusive).
        assertEq(_code(5000), 0);
        assertEq(_code(5150), 0, "upper edge in band");
        assertEq(_code(4850), 0, "lower edge in band");
        assertEq(_code(5151), 9, "upper edge + 1bp requests");
        assertEq(_code(4849), 9, "lower edge - 1bp requests");
        assertEq(_code(9000), 9);
        assertEq(_code(1000), 9);
    }

    function test_policyTable_pendingCooldownTimeout() public {
        _mirror(5300);
        uint256 t0 = block.timestamp;
        _sync(1); // request #1 at t0
        assertEq(reactive.requestCount(), 1);
        assertTrue(reactive.pending());

        // pending, inside timeout → 1 (pending gate precedes cooldown)
        vm.warp(t0 + 1);
        (uint8 c,) = reactive.previewDecision(1e24, 1e24);
        assertEq(c, 1);
        vm.warp(t0 + 19);
        (c,) = reactive.previewDecision(1e24, 1e24);
        assertEq(c, 1);
        // pending timed out (20 s) and cooldown (3 s) passed → request again
        vm.warp(t0 + 20);
        (c,) = reactive.previewDecision(1e24, 1e24);
        assertEq(c, 9);

        // Holdings clears pending; cooldown still applies from the last request.
        vm.warp(t0 + 1);
        _mirror(5300);
        assertFalse(reactive.pending());
        (c,) = reactive.previewDecision(1e24, 1e24);
        assertEq(c, 2, "cooldown");
        vm.warp(t0 + 2);
        (c,) = reactive.previewDecision(1e24, 1e24);
        assertEq(c, 2, "cooldown boundary - 1s");
        vm.warp(t0 + 3);
        (c,) = reactive.previewDecision(1e24, 1e24);
        assertEq(c, 9, "cooldown boundary");
    }

    function test_policyTable_dustAndPaused() public {
        // vault value at price 1 is 10_000e18 (token1 units); drift 151 bps → trade value 151e18.
        reactive.setGates(3, 20, 152e18);
        assertEq(_code(5151), 3, "dust");
        assertEq(_code(5153), 9, "above dust");

        reactive.setPaused(true);
        assertEq(_code(5300), 4, "paused");
        reactive.setPaused(false);
        assertEq(_code(5300), 9);
    }

    function test_policyDecisionEventEmittedForEveryDecision() public {
        _mirror(5000);
        vm.expectEmit(true, false, false, true, address(reactive));
        emit KairosReactive.PolicyDecision(bytes32(uint256(7)), 0, 5000);
        _sync(7);
        assertEq(sys.cbCount(), 0, "in band: no callback");
    }

    // ---------------------------------------------------------------- 4. payload
    function test_callbackPayload() public {
        uint256 originTx = _skewAndReact();
        assertEq(sys.cbCount(), 1);
        MockSystem.Cb memory c = sys.cb(0);
        assertEq(c.requester, address(reactive));
        assertEq(c.chainId, 84532);
        assertEq(c.recipient, address(vault));
        assertEq(c.gasLimit, GAS_LIMIT);

        bytes memory p = c.payload;
        bytes4 sel;
        assembly {
            sel := mload(add(p, 32))
        }
        assertEq(sel, KairosVault.rebalance.selector);
        bytes memory args = new bytes(p.length - 4);
        for (uint256 i = 0; i < args.length; i++) args[i] = p[i + 4];
        (address first, bytes32 o, uint256 blk, uint112 r0, uint112 r1) =
            abi.decode(args, (address, bytes32, uint256, uint112, uint112));
        assertEq(first, address(0), "first arg reserved for injection");
        assertEq(o, bytes32(originTx), "originTx == log.txHash");
        assertEq(blk, block.number);
        (uint112 lr0, uint112 lr1) = _reserves();
        assertEq(r0, lr0);
        assertEq(r1, lr1);
    }

    function test_ignoresOtherChainsAndContracts() public {
        IReactive.LogRecord memory r;
        r.chainId = 1;
        r.contractAddress = address(pair);
        r.topic0 = reactive.SYNC_TOPIC();
        r.data = abi.encode(uint112(1), uint112(1e24));
        vm.prank(SYSTEM_ADDR);
        reactive.react(r); // wrong chain: no-op, no revert
        r.chainId = DEST_CHAIN;
        r.contractAddress = address(0xdead);
        vm.prank(SYSTEM_ADDR);
        reactive.react(r); // unknown contract: no-op
        assertEq(sys.cbCount(), 0);
    }

    function test_ownerBounds() public {
        vm.expectRevert(KairosReactive.PolicyOutOfBounds.selector);
        reactive.setGates(3601, 20, 0); // cooldown > 1 h
        vm.expectRevert(KairosReactive.PolicyOutOfBounds.selector);
        reactive.setGates(3, 4, 0); // pending timeout < 5 s
        vm.expectRevert(KairosReactive.GasLimitOutOfBounds.selector);
        reactive.setCallbackGasLimit(99_999);
        vm.prank(address(0xBAD));
        vm.expectRevert();
        reactive.setPaused(true);
        vm.prank(address(0xBAD));
        vm.expectRevert();
        reactive.setGates(3, 20, 0);
    }

    // ---------------------------------------------------------------- 12. coverDebt
    function test_coverDebtReactive() public {
        vm.deal(address(reactive), 1 ether);
        sys.setDebt(address(reactive), 0.3 ether);
        (uint256 bal, uint256 debt) = reactive.reserveHealth();
        assertEq(bal, 1 ether);
        assertEq(debt, 0.3 ether);
        vm.prank(address(0xCAFE)); // anyone
        reactive.coverDebt();
        (bal, debt) = reactive.reserveHealth();
        assertEq(debt, 0);
        assertEq(bal, 0.7 ether);
    }
}
