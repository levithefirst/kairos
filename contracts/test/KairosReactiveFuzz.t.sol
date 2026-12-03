// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {IReactive} from "reactive-lib/interfaces/IReactive.sol";
import {AbstractPayer} from "reactive-lib/base/AbstractPayer.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Vm} from "forge-std/Test.sol";
import {MockSystem} from "./mocks/MockSystem.sol";
import {KairosFixture} from "./KairosFixture.sol";
import {KairosReactive} from "../src/KairosReactive.sol";
import {KairosMath} from "../src/lib/KairosMath.sol";

/// @notice Fuzz + edge tests for the Lasna decision contract (react / previewDecision / policy mirror / gates).
contract KairosReactiveFuzzTest is KairosFixture {
    function _sys(IReactive.LogRecord memory r) internal {
        vm.prank(SYSTEM_ADDR);
        reactive.react(r);
    }

    function _holdings(uint256 b0, uint256 b1) internal {
        IReactive.LogRecord memory r;
        r.chainId = DEST_CHAIN;
        r.contractAddress = address(vault);
        r.topic0 = reactive.HOLDINGS_TOPIC();
        r.data = abi.encode(b0, b1);
        r.opCode = 1;
        _sys(r);
    }

    function _syncRec(uint112 r0, uint112 r1, uint256 txh) internal view returns (IReactive.LogRecord memory r) {
        r.chainId = DEST_CHAIN;
        r.contractAddress = address(pair);
        r.topic0 = reactive.SYNC_TOPIC();
        r.data = abi.encode(r0, r1);
        r.opCode = 1;
        r.txHash = txh;
        r.blockNumber = 77;
    }

    // ------------------------------------------------------------------ previewDecision
    function testFuzz_decision_weightBoundedAndCodeConsistent(uint256 b0, uint256 b1, uint112 r0, uint112 r1) public {
        b0 = bound(b0, 0, 1e30);
        b1 = bound(b1, 0, 1e30);
        r0 = uint112(bound(r0, 1, 1e30));
        r1 = uint112(bound(r1, 1, 1e30));
        _holdings(b0, b1);
        (uint8 code, uint256 w) = reactive.previewDecision(r0, r1);
        assertLe(w, 10_000);
        assertEq(w, KairosMath.weight0Bps(b0, b1, r0, r1), "same maths as the vault");
        if (KairosMath.inBand(w, 5000, 150)) assertEq(code, reactive.CODE_IN_BAND());
        else assertTrue(code == reactive.CODE_REQUEST() || code == reactive.CODE_DUST());
    }

    function testFuzz_decision_pausedAlwaysWinsOverEverythingElse(uint256 b0, uint256 b1, uint112 r0, uint112 r1) public {
        b0 = bound(b0, 0, 1e30);
        b1 = bound(b1, 0, 1e30);
        r0 = uint112(bound(r0, 1, 1e30));
        r1 = uint112(bound(r1, 1, 1e30));
        _holdings(b0, b1);
        reactive.setPaused(true);
        (uint8 code,) = reactive.previewDecision(r0, r1);
        assertEq(code, reactive.CODE_PAUSED());
    }

    function testFuzz_react_requestsAtMostOncePerPending(uint256 n) public {
        n = bound(n, 2, 12);
        _holdings(10e18, 1e18); // heavily token0: out of band at price 1
        for (uint256 i = 0; i < n; i++) _sys(_syncRec(1e24, 1e24, i + 1));
        assertEq(sys.cbCount(), 1, "pending blocks every later Sync until Holdings / Skipped / timeout");
        assertTrue(reactive.pending());
    }

    function testFuzz_react_timeoutReopensTheGate(uint256 dt) public {
        dt = bound(dt, 0, 2000);
        _holdings(10e18, 1e18);
        _sys(_syncRec(1e24, 1e24, 1));
        vm.warp(block.timestamp + dt);
        _sys(_syncRec(1e24, 1e24, 2));
        // pendingTimeoutSec = 20 and cooldown = 3 in the fixture
        assertEq(sys.cbCount(), dt >= 20 ? 2 : 1);
    }

    function testFuzz_react_ignoresOtherChains(uint256 chainId) public {
        vm.assume(chainId != DEST_CHAIN);
        _holdings(10e18, 1e18);
        IReactive.LogRecord memory r = _syncRec(1e24, 1e24, 1);
        r.chainId = chainId;
        _sys(r);
        assertEq(sys.cbCount(), 0);
        assertFalse(reactive.pending());
    }

    function testFuzz_react_ignoresUnsubscribedEmitters(address emitter) public {
        vm.assume(emitter != address(pair) && emitter != address(vault));
        _holdings(10e18, 1e18);
        IReactive.LogRecord memory r = _syncRec(1e24, 1e24, 1);
        r.contractAddress = emitter;
        _sys(r);
        assertEq(sys.cbCount(), 0);
    }

    function testFuzz_react_rejectsEveryCallerExceptSystem(address caller) public {
        vm.assume(caller != SYSTEM_ADDR);
        IReactive.LogRecord memory r;
        vm.prank(caller);
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, caller, SYSTEM_ADDR));
        reactive.react(r);
    }

    function testFuzz_react_callbackPayloadCarriesOriginAndSeenReserves(uint112 r0, uint112 r1, uint256 txh, uint256 blk) public {
        r0 = uint112(bound(r0, 1e18, 1e30));
        r1 = uint112(bound(r1, 1e18, 1e30));
        _holdings(10e18, 1e18);
        IReactive.LogRecord memory rec = _syncRec(r0, r1, txh);
        rec.blockNumber = blk;
        (uint8 expected,) = reactive.previewDecision(r0, r1);
        _sys(rec);
        if (expected == reactive.CODE_REQUEST()) {
            MockSystem.Cb memory c = _lastCb();
            assertEq(c.recipient, address(vault));
            assertEq(c.chainId, DEST_CHAIN);
            (address inj, bytes32 o, uint256 b, uint112 s0, uint112 s1) =
                abi.decode(_args(c.payload), (address, bytes32, uint256, uint112, uint112));
            assertEq(inj, address(0), "the network injects the sender; we send the zero placeholder");
            assertEq(o, bytes32(txh));
            assertEq(b, blk);
            assertEq(s0, r0);
            assertEq(s1, r1);
        } else {
            assertEq(sys.cbCount(), 0);
        }
    }

    function _lastCb() internal view returns (MockSystem.Cb memory) {
        return sys.cb(sys.cbCount() - 1);
    }

    function _args(bytes memory payload) internal pure returns (bytes memory out) {
        out = new bytes(payload.length - 4);
        for (uint256 i = 0; i < out.length; i++) out[i] = payload[i + 4];
    }

    // ------------------------------------------------------------------ policy mirror
    function testFuzz_mirror_acceptsOnlyInBounds(uint16 t, uint16 band, uint16 slip, uint16 mt, uint32 cd) public {
        IReactive.LogRecord memory r;
        r.chainId = DEST_CHAIN;
        r.contractAddress = address(vault);
        r.topic0 = reactive.POLICY_TOPIC();
        r.data = abi.encode(t, band, slip, mt, cd);
        r.opCode = 1;
        _sys(r);
        (uint16 pt, uint16 pb,,,) = reactive.policy();
        if (t >= 1000 && t <= 9000 && band >= 50 && band <= 1000) {
            assertEq(pt, t);
            assertEq(pb, band);
        } else {
            assertEq(pt, 5000, "out-of-bounds mirror rejected, old policy kept");
            assertEq(pb, 150);
        }
    }

    function testFuzz_gates_boundsEnforced(uint32 cd, uint32 timeout, uint128 minTrade) public {
        bool ok = cd <= 3600 && timeout >= 5 && timeout <= 600;
        if (!ok) vm.expectRevert(KairosReactive.PolicyOutOfBounds.selector);
        reactive.setGates(cd, timeout, minTrade);
        if (ok) {
            (,, uint32 c, uint32 t, uint128 m) = reactive.policy();
            assertEq(c, cd);
            assertEq(t, timeout);
            assertEq(m, minTrade);
        }
    }

    function testFuzz_gasLimit_bounds(uint64 g) public {
        bool ok = g >= 200_000 && g <= 3_000_000;
        if (!ok) vm.expectRevert(KairosReactive.GasLimitOutOfBounds.selector);
        reactive.setCallbackGasLimit(g);
        if (ok) assertEq(reactive.callbackGasLimit(), g);
    }

    function testFuzz_ownerOnly(address caller) public {
        vm.assume(caller != address(this));
        vm.startPrank(caller);
        bytes memory err = abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, caller);
        vm.expectRevert(err);
        reactive.setPaused(true);
        vm.expectRevert(err);
        reactive.clearPending();
        vm.expectRevert(err);
        reactive.setGates(1, 10, 0);
        vm.expectRevert(err);
        reactive.setCallbackGasLimit(300_000);
        vm.expectRevert(err);
        reactive.withdrawNative(payable(caller), 0);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------ pending lifecycle
    function test_pending_clearedByHoldingsSkippedAndOwner() public {
        _holdings(10e18, 1e18);
        _sys(_syncRec(1e24, 1e24, 1));
        assertTrue(reactive.pending());
        _holdings(5e18, 5e18);
        assertFalse(reactive.pending(), "Holdings clears");

        vm.warp(block.timestamp + 10);
        _holdings(10e18, 1e18);
        _sys(_syncRec(1e24, 1e24, 2));
        assertTrue(reactive.pending());
        IReactive.LogRecord memory sk;
        sk.chainId = DEST_CHAIN;
        sk.contractAddress = address(vault);
        sk.topic0 = reactive.SKIPPED_TOPIC();
        sk.topic1 = uint256(bytes32(uint256(2)));
        sk.opCode = 2;
        _sys(sk);
        assertFalse(reactive.pending(), "RebalanceSkipped clears");

        vm.warp(block.timestamp + 10);
        _sys(_syncRec(1e24, 1e24, 3));
        assertTrue(reactive.pending());
        reactive.clearPending();
        assertFalse(reactive.pending(), "owner can clear");
    }

    function test_requestCount_andLastRequestAt() public {
        _holdings(10e18, 1e18);
        _sys(_syncRec(1e24, 1e24, 1));
        assertEq(reactive.requestCount(), 1);
        assertEq(reactive.lastRequestAt(), block.timestamp);
    }

    function test_constructor_policyBoundsRejected() public {
        KairosReactive.Policy memory p = _reactivePolicy();
        p.pendingTimeoutSec = 1; // < 5
        vm.expectRevert(KairosReactive.PolicyOutOfBounds.selector);
        new KairosReactive(DEST_CHAIN, address(pair), address(vault), p, GAS_LIMIT, 0, 0);
    }

    function test_constructor_gasLimitBoundsRejected() public {
        vm.expectRevert(KairosReactive.GasLimitOutOfBounds.selector);
        new KairosReactive(DEST_CHAIN, address(pair), address(vault), _reactivePolicy(), 1000, 0, 0);
    }
}
