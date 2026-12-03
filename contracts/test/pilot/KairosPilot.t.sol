// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Test, Vm} from "forge-std/Test.sol";
import {IReactive} from "reactive-lib/interfaces/IReactive.sol";
import {AbstractCallback} from "reactive-lib/base/AbstractCallback.sol";

import {DemoToken} from "../../src/DemoToken.sol";
import {OraclePool} from "../../src/v3/OraclePool.sol";
import {KairosVaultV3} from "../../src/v3/KairosVaultV3.sol";
import {PilotVault} from "../../src/pilot/PilotVault.sol";
import {PilotScorer} from "../../src/pilot/PilotScorer.sol";
import {PolicyRegistry} from "../../src/pilot/PolicyRegistry.sol";
import {KairosPilotReactive} from "../../src/pilot/KairosPilotReactive.sol";
import {MockSystem} from "../mocks/MockSystem.sol";
import {MockCallbackProxy} from "../mocks/MockCallbackProxy.sol";
import {MockAggregator} from "../mocks/MockAggregator.sol";

contract ScorerHarness {
    function score(uint256 v, int256 d, uint16 lo, uint16 hi) external pure returns (uint16) {
        return PilotScorer.score(v, d, lo, hi);
    }
}

/// @notice Kairos Pilot: AI policy loop (agent-signed EIP-712 policies, on-chain scorer cap, veto, fallback).
contract KairosPilotTest is Test {
    address internal constant SYSTEM_ADDR = 0x8888888888888888888888888888888888888888;
    uint256 internal constant DEST_CHAIN = 84532;
    int256 internal constant P0 = 1577e8;
    uint256 internal constant AGENT_PK = 0xA11CE;

    DemoToken internal kETH;
    DemoToken internal kUSD;
    MockAggregator internal agg;
    OraclePool internal pool;
    MockSystem internal sys;
    MockCallbackProxy internal proxy;
    PilotVault internal vault;
    PolicyRegistry internal reg;
    KairosPilotReactive internal reactive;
    ScorerHarness internal sh;
    address internal agentAddr;
    uint256 internal txCounter = 0xB000;

    function setUp() public {
        vm.warp(1_800_000_000);
        agentAddr = vm.addr(AGENT_PK);
        sh = new ScorerHarness();
        kETH = new DemoToken("Pilot ETH", "pETH", address(this));
        kUSD = new DemoToken("Pilot USD", "pUSD", address(this));
        agg = new MockAggregator(8);
        agg.push(P0);
        pool = new OraclePool(address(kETH), address(kUSD), address(agg), 30, 3600);
        kETH.mint(address(pool), 1_000 ether);
        kUSD.mint(address(pool), 2_000_000 ether);

        vm.etch(SYSTEM_ADDR, address(new MockSystem()).code);
        sys = MockSystem(payable(SYSTEM_ADDR));
        proxy = new MockCallbackProxy();

        address predicted = makeAddr("KairosPilotReactive");
        vault = new PilotVault(address(proxy), predicted, address(pool), _vaultPolicy());
        reg = new PolicyRegistry(address(proxy), predicted, address(vault), agentAddr, _config(), 50, 5000);
        vault.setRegistry(address(reg));

        kETH.mint(address(this), 10 ether);
        kUSD.mint(address(this), 15_770 ether);
        kETH.approve(address(vault), type(uint256).max);
        kUSD.approve(address(vault), type(uint256).max);
        vault.deposit(10 ether, 15_770 ether, 0, address(this));

        deployCodeTo(
            "out/KairosPilotReactive.sol/KairosPilotReactive.json",
            abi.encode(DEST_CHAIN, address(agg), address(reg), uint64(1_500_000), uint32(3600), P0),
            predicted
        );
        reactive = KairosPilotReactive(payable(predicted));
    }

    function _vaultPolicy() internal pure returns (KairosVaultV3.Policy memory) {
        return KairosVaultV3.Policy({
            targetWeightBps: 5000,
            bandBps: 50,
            maxSlippageBps: 50,
            maxTradeBps: 5000,
            cooldownSec: 0,
            maxPriceAgeSec: 3600,
            maxDeviationBps: 500
        });
    }

    function _config() internal pure returns (PolicyRegistry.Config memory) {
        return PolicyRegistry.Config({
            minBand: 10,
            maxBand: 500,
            minTarget: 3000,
            maxTarget: 7000,
            maxBandStep: 100,
            maxTargetStep: 1000,
            scorerTolBps: 5000,
            minIntervalSec: 60,
            vetoWindowSec: 60,
            agentTimeoutSec: 300,
            requestIntervalSec: 120
        });
    }

    // ---------------------------------------------------------------- helpers

    function _rec(Vm.Log memory l) internal returns (IReactive.LogRecord memory r) {
        r.chainId = DEST_CHAIN;
        r.contractAddress = l.emitter;
        r.topic0 = uint256(l.topics[0]);
        r.topic1 = l.topics.length > 1 ? uint256(l.topics[1]) : 0;
        r.topic2 = l.topics.length > 2 ? uint256(l.topics[2]) : 0;
        r.data = l.data;
        r.blockNumber = block.number;
        r.opCode = l.topics.length;
        r.txHash = ++txCounter;
    }

    function _inject(bytes memory payload, address sender) internal pure returns (bytes memory out) {
        out = bytes.concat(payload);
        assembly {
            mstore(add(out, 36), sender)
        }
    }

    /// @dev New Chainlink round -> reactive -> callback to the registry. Returns the registry's logs.
    function _price(int256 answer) internal returns (Vm.Log[] memory logs) {
        uint256 before = sys.cbCount();
        vm.recordLogs();
        agg.push(answer);
        Vm.Log[] memory a = vm.getRecordedLogs();
        for (uint256 i = 0; i < a.length; i++) {
            if (a[i].emitter == address(agg) && a[i].topics.length > 0 && uint256(a[i].topics[0]) == reactive.ANSWER_UPDATED_TOPIC()) {
                vm.prank(SYSTEM_ADDR);
                reactive.react(_rec(a[i]));
            }
        }
        if (sys.cbCount() == before) return logs;
        MockSystem.Cb memory c = sys.cb(sys.cbCount() - 1);
        vm.recordLogs();
        vm.prank(address(proxy));
        (bool ok, bytes memory ret) = c.recipient.call{gas: c.gasLimit}(_inject(c.payload, c.requester));
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        logs = vm.getRecordedLogs();
    }

    function _has(Vm.Log[] memory logs, bytes32 t) internal view returns (bool) {
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter == address(reg) && logs[i].topics[0] == t) return true;
        }
        return false;
    }

    function _upd(uint16 band, uint16 target) internal view returns (PolicyRegistry.PolicyUpdate memory u) {
        u = PolicyRegistry.PolicyUpdate({
            requestId: reg.currentRequestId(),
            nonce: reg.nextNonce(),
            bandBps: band,
            targetWeightBps: target,
            reasoningHash: keccak256("because"),
            modelId: bytes32("gemini-test"),
            deadline: uint64(block.timestamp + 600)
        });
    }

    function _sign(PolicyRegistry.PolicyUpdate memory u, uint256 pk) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, reg.digest(u));
        return abi.encodePacked(r, s, v);
    }

    function _submit(uint16 band, uint16 target) internal {
        PolicyRegistry.PolicyUpdate memory u = _upd(band, target);
        reg.submitPolicy(u, _sign(u, AGENT_PK));
    }

    /// @dev Opens request #1 with calm features (scorer band ~45 -> allowed AI band 22..67).
    function _openRequest() internal {
        _price(P0 + 1e8);
        assertTrue(reg.requestOpen());
    }

    // ---------------------------------------------------------------- scorer

    function test_scorer_mathMatchesHandComputation() public view {
        assertEq(sh.score(0, 0, 10, 500), 45); // calm: 25 + h3(20)
        assertEq(sh.score(10, 2, 10, 500), 60); // 25 + 21 + 0.5*8 + 10
        assertEq(sh.score(10, -2, 10, 500), 60); // drift sign does not matter
        assertEq(sh.score(50, 40, 10, 500), 150); // 25 + 120 + 0.5*10
        assertEq(sh.score(1000, 0, 10, 500), 500); // clamped to max
        assertEq(sh.score(0, 0, 100, 500), 100); // clamped to min
    }

    function testFuzz_scorer_alwaysInRange(uint256 v, int256 d) public view {
        v = bound(v, 0, 1e30);
        d = bound(d, -1e30, 1e30);
        uint16 s = sh.score(v, d, 10, 500);
        assertGe(s, 10);
        assertLe(s, 500);
    }

    function test_scorer_capsAiBand() public {
        _openRequest();
        uint16 s = reg.scorerBand();
        vm.recordLogs();
        _submit(140, 5000); // within step (+90) but far above scorer*(1.5)
        (, uint16 band,,,,,,) = reg.pending();
        assertEq(band, uint16((uint256(s) * 15_000) / 10_000));
        assertLt(band, 140);
    }

    // ---------------------------------------------------------------- guards

    function test_bounds_rejectOutOfRange() public {
        _openRequest();
        PolicyRegistry.PolicyUpdate memory u = _upd(5, 5000);
        bytes memory sig = _sign(u, AGENT_PK);
        vm.expectRevert(PolicyRegistry.OutOfBounds.selector);
        reg.submitPolicy(u, sig);
        u = _upd(600, 5000);
        sig = _sign(u, AGENT_PK);
        vm.expectRevert(PolicyRegistry.OutOfBounds.selector);
        reg.submitPolicy(u, sig);
        u = _upd(50, 2000);
        sig = _sign(u, AGENT_PK);
        vm.expectRevert(PolicyRegistry.OutOfBounds.selector);
        reg.submitPolicy(u, sig);
        u = _upd(50, 8000);
        sig = _sign(u, AGENT_PK);
        vm.expectRevert(PolicyRegistry.OutOfBounds.selector);
        reg.submitPolicy(u, sig);
    }

    function testFuzz_bounds(uint16 band, uint16 target) public {
        _openRequest();
        PolicyRegistry.PolicyUpdate memory u = _upd(band, target);
        bytes memory sig = _sign(u, AGENT_PK);
        bool inB = band >= 10 && band <= 500 && target >= 3000 && target <= 7000;
        if (!inB) {
            vm.expectRevert(PolicyRegistry.OutOfBounds.selector);
            reg.submitPolicy(u, sig);
        } else {
            try reg.submitPolicy(u, sig) {
                (, uint16 b, uint16 t,,,,,) = reg.pending();
                assertLe(b > 50 ? b - 50 : 50 - b, 100);
                assertLe(t > 5000 ? t - 5000 : 5000 - t, 1000);
            } catch {}
        }
    }

    function test_stepCap_rejectsBigTargetJump() public {
        _openRequest();
        PolicyRegistry.PolicyUpdate memory u = _upd(50, 6500);
        bytes memory sig = _sign(u, AGENT_PK);
        vm.expectRevert(PolicyRegistry.StepTooLarge.selector);
        reg.submitPolicy(u, sig);
        _submit(50, 6000); // exactly the max step is allowed
    }

    function test_minInterval_rejectsTooSoon() public {
        PolicyRegistry.Config memory c = _config();
        c.minIntervalSec = 1000;
        reg.setConfig(c);
        _openRequest();
        _submit(50, 5200);
        vm.warp(block.timestamp + 61);
        _price(P0 + 2e8); // activates
        vm.warp(block.timestamp + 121);
        _price(P0 + 1e8); // new request
        assertTrue(reg.requestOpen());
        PolicyRegistry.PolicyUpdate memory u = _upd(50, 5300);
        bytes memory sig = _sign(u, AGENT_PK);
        vm.expectRevert(PolicyRegistry.TooSoon.selector);
        reg.submitPolicy(u, sig);
    }

    function test_replay_sameSignatureTwiceReverts() public {
        _openRequest();
        PolicyRegistry.PolicyUpdate memory u = _upd(50, 5200);
        bytes memory sig = _sign(u, AGENT_PK);
        reg.submitPolicy(u, sig);
        vm.expectRevert(PolicyRegistry.BadNonce.selector);
        reg.submitPolicy(u, sig);
    }

    function test_replay_oldNonceOnNewRequestReverts() public {
        _openRequest();
        PolicyRegistry.PolicyUpdate memory u = _upd(50, 5200);
        reg.submitPolicy(u, _sign(u, AGENT_PK));
        vm.warp(block.timestamp + 61);
        _price(P0 + 2e8);
        vm.warp(block.timestamp + 121);
        _price(P0 + 1e8);
        u.requestId = reg.currentRequestId(); // old nonce, new request
        bytes memory sig = _sign(u, AGENT_PK);
        vm.expectRevert(PolicyRegistry.BadNonce.selector);
        reg.submitPolicy(u, sig);
    }

    function test_badSigner_reverts() public {
        _openRequest();
        PolicyRegistry.PolicyUpdate memory u = _upd(50, 5200);
        bytes memory sig = _sign(u, 0xBAD);
        vm.expectRevert(PolicyRegistry.BadSigner.selector);
        reg.submitPolicy(u, sig);
    }

    function test_staleRequest_andExpired() public {
        PolicyRegistry.PolicyUpdate memory u = _upd(50, 5200);
        bytes memory sig = _sign(u, AGENT_PK);
        vm.expectRevert(PolicyRegistry.StaleRequest.selector); // nothing requested yet
        reg.submitPolicy(u, sig);
        _openRequest();
        u = _upd(50, 5200);
        u.deadline = uint64(block.timestamp - 1);
        sig = _sign(u, AGENT_PK);
        vm.expectRevert(PolicyRegistry.Expired.selector);
        reg.submitPolicy(u, sig);
    }

    // ---------------------------------------------------------------- veto and fallback

    function test_veto_blocksActivation() public {
        _openRequest();
        _submit(60, 5800);
        vm.prank(makeAddr("stranger"));
        vm.expectRevert();
        reg.veto();
        reg.veto();
        vm.warp(block.timestamp + 61);
        Vm.Log[] memory logs = _price(P0 + 2e8);
        assertFalse(_has(logs, PolicyRegistry.PolicyActivated.selector));
        assertEq(reg.activeTarget(), 5000);
        (,,,,,, bool exists,) = reg.pending();
        assertFalse(exists);
        assertEq(reg.vetoes(), 1);
    }

    function test_veto_closedAfterWindow() public {
        _openRequest();
        _submit(60, 5800);
        vm.warp(block.timestamp + 60);
        vm.expectRevert(PolicyRegistry.VetoClosed.selector);
        reg.veto();
    }

    function test_fallback_whenAgentSilent() public {
        _openRequest();
        _submit(60, 5800);
        vm.warp(block.timestamp + 61);
        _price(P0 + 2e8); // activate AI policy
        assertEq(reg.activeTarget(), 5800);
        vm.warp(block.timestamp + 121);
        _price(P0 + 1e8); // request #2, agent stays silent
        assertTrue(reg.requestOpen());
        vm.warp(block.timestamp + 301);
        Vm.Log[] memory logs = _price(P0 + 15e7);
        assertTrue(_has(logs, PolicyRegistry.FallbackApplied.selector));
        assertEq(reg.activeTarget(), 5000);
        assertEq(reg.activeBand(), 50);
        (uint16 t, uint16 b,,,,,) = vault.policy();
        assertEq(t, 5000);
        assertEq(b, 50);
        assertEq(reg.fallbacks(), 1);
    }

    function test_noFallbackBeforeTimeout() public {
        _openRequest();
        vm.warp(block.timestamp + 200);
        Vm.Log[] memory logs = _price(P0 + 15e7);
        assertFalse(_has(logs, PolicyRegistry.FallbackApplied.selector));
        assertTrue(reg.requestOpen());
    }

    // ---------------------------------------------------------------- callbacks and features

    function test_forged_directOnPriceReverts() public {
        vm.expectRevert();
        reg.onPrice(address(reactive), bytes32(0), 0, P0, 0, 0);
        vm.prank(address(proxy));
        vm.expectRevert(abi.encodeWithSelector(AbstractCallback.CallbackNotAuthorized.selector, address(this), address(reactive)));
        reg.onPrice(address(this), bytes32(0), 0, P0, 0, 0);
    }

    function test_forged_vaultHooksOnlyRegistry() public {
        vm.expectRevert(PilotVault.NotRegistry.selector);
        vault.applyPilotPolicy(9000, 1000);
        vm.expectRevert(PilotVault.NotRegistry.selector);
        vault.pilotRebalance(bytes32(0), 0, P0);
        vm.expectRevert(PilotVault.RegistrySet.selector);
        vault.setRegistry(address(1));
    }

    function test_reactive_ewmaFeatures() public {
        _price(P0 + 1577e5); // +10 bps
        assertEq(reactive.volE2(), 300); // 0.3 * 1000
        assertEq(reactive.driftE2(), 300);
        _price(P0); // about -9.99 bps
        assertGt(reactive.volE2(), 300);
        assertLt(reactive.driftE2(), 300);
        assertEq(reactive.rounds(), 2);
    }

    function test_reactive_skipsStaleRound() public {
        uint256 before = sys.cbCount();
        vm.recordLogs();
        agg.push(P0, block.timestamp - 7200);
        Vm.Log[] memory a = vm.getRecordedLogs();
        vm.prank(SYSTEM_ADDR);
        reactive.react(_rec(a[a.length - 1]));
        assertEq(sys.cbCount(), before);
    }

    // ---------------------------------------------------------------- full loop

    /// @dev Chainlink round -> features -> PolicyRequested -> agent signs -> veto window -> next round activates the
    ///      AI policy and rebalances the vault to the new target in the same callback. No keeper.
    function test_fullLoop_aiPolicyActivatesAndRebalances() public {
        _openRequest();
        assertEq(reg.currentRequestId(), 1);
        _submit(40, 6000);
        vm.warp(block.timestamp + 61);
        Vm.Log[] memory logs = _price(P0 + 1e8);
        assertTrue(_has(logs, PolicyRegistry.PolicyActivated.selector));
        (uint16 t, uint16 b,,,,,) = vault.policy();
        assertEq(t, 6000);
        assertEq(b, 40);
        uint256 w = vault.currentWeightBps();
        assertApproxEqAbs(w, 6000, 40);
        assertEq(vault.rebalanceCount(), 1);
        assertEq(reg.activations(), 1);
    }

    function test_fullLoop_tenRounds() public {
        uint16[5] memory targets = [uint16(5500), 6000, 5500, 5000, 4500];
        for (uint256 i = 0; i < 5; i++) {
            vm.warp(block.timestamp + 121);
            _price(P0 + (i % 2 == 0 ? int256(1e8) : int256(-1e8)));
            assertTrue(reg.requestOpen());
            _submit(50, targets[i]);
            vm.warp(block.timestamp + 61);
            _price(P0 + (i % 2 == 0 ? int256(2e8) : int256(-2e8)));
            assertEq(reg.activeTarget(), targets[i]);
        }
        assertEq(reg.activations(), 5);
        assertEq(reactive.rounds(), 10);
    }
}
