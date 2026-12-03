// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Test, Vm} from "forge-std/Test.sol";
import {IReactive} from "reactive-lib/interfaces/IReactive.sol";
import {AbstractCallback} from "reactive-lib/base/AbstractCallback.sol";
import {AbstractPayer} from "reactive-lib/base/AbstractPayer.sol";

import {DemoToken} from "../src/DemoToken.sol";
import {OraclePool} from "../src/v3/OraclePool.sol";
import {OracleMath} from "../src/v3/OracleMath.sol";
import {KairosVaultV3} from "../src/v3/KairosVaultV3.sol";
import {KairosReactiveV3} from "../src/v3/KairosReactiveV3.sol";
import {MockSystem} from "./mocks/MockSystem.sol";
import {MockCallbackProxy} from "./mocks/MockCallbackProxy.sol";
import {MockAggregator} from "./mocks/MockAggregator.sol";

/// @notice Kairos v3: Chainlink-priced vault + reactive contract that listens to the aggregator's AnswerUpdated.
///         Covers the normal loop, stale price, price spike, forged callbacks and replay, on both sides.
contract KairosV3Test is Test {
    address internal constant SYSTEM_ADDR = 0x8888888888888888888888888888888888888888;
    uint256 internal constant DEST_CHAIN = 84532;
    uint64 internal constant GAS_LIMIT = 900_000;
    int256 internal constant P0 = 1577e8;

    DemoToken internal kETH;
    DemoToken internal kUSD;
    MockAggregator internal agg;
    OraclePool internal pool;
    MockSystem internal sys;
    MockCallbackProxy internal proxy;
    KairosVaultV3 internal vault;
    KairosReactiveV3 internal reactive;
    uint256 internal txCounter = 0xA000;

    function setUp() public {
        vm.warp(1_800_000_000);
        kETH = new DemoToken("Kairos v3 Demo ETH", "k3ETH", address(this));
        kUSD = new DemoToken("Kairos v3 Demo USD", "k3USD", address(this));
        agg = new MockAggregator(8);
        agg.push(P0 - 1e8);
        agg.push(P0);

        pool = new OraclePool(address(kETH), address(kUSD), address(agg), 30, 3600);
        kETH.mint(address(pool), 1_000 ether);
        kUSD.mint(address(pool), 2_000_000 ether);

        vm.etch(SYSTEM_ADDR, address(new MockSystem()).code);
        sys = MockSystem(payable(SYSTEM_ADDR));
        proxy = new MockCallbackProxy();

        address predicted = makeAddr("KairosReactiveV3");
        vault = new KairosVaultV3(address(proxy), predicted, address(pool), _vaultPolicy());
        kETH.mint(address(this), 10 ether);
        kUSD.mint(address(this), 15_770 ether);
        kETH.approve(address(vault), type(uint256).max);
        kUSD.approve(address(vault), type(uint256).max);
        vault.deposit(10 ether, 15_770 ether, 0, address(this));

        deployCodeTo(
            "out/KairosReactiveV3.sol/KairosReactiveV3.json",
            abi.encode(
                DEST_CHAIN, address(agg), address(vault), uint8(8), _reactivePolicy(), GAS_LIMIT, 10 ether, 15_770 ether, P0
            ),
            predicted
        );
        reactive = KairosReactiveV3(payable(predicted));
    }

    function _vaultPolicy() internal pure returns (KairosVaultV3.Policy memory) {
        return KairosVaultV3.Policy({
            targetWeightBps: 5000,
            bandBps: 10,
            maxSlippageBps: 50,
            maxTradeBps: 5000,
            cooldownSec: 30,
            maxPriceAgeSec: 3600,
            maxDeviationBps: 200
        });
    }

    function _reactivePolicy() internal pure returns (KairosReactiveV3.Policy memory) {
        return KairosReactiveV3.Policy({
            targetWeightBps: 5000,
            bandBps: 10,
            cooldownSec: 0,
            pendingTimeoutSec: 60,
            maxPriceAgeSec: 3600,
            maxDeviationBps: 200,
            minTradeValue: 1 ether
        });
    }

    // ---------------------------------------------------------------- helpers

    function _rec(Vm.Log memory l) internal returns (IReactive.LogRecord memory r) {
        r.chainId = DEST_CHAIN;
        r.contractAddress = l.emitter;
        r.topic0 = l.topics.length > 0 ? uint256(l.topics[0]) : 0;
        r.topic1 = l.topics.length > 1 ? uint256(l.topics[1]) : 0;
        r.topic2 = l.topics.length > 2 ? uint256(l.topics[2]) : 0;
        r.topic3 = l.topics.length > 3 ? uint256(l.topics[3]) : 0;
        r.data = l.data;
        r.blockNumber = block.number;
        r.opCode = l.topics.length;
        r.txHash = ++txCounter;
    }

    /// @dev Delivers every log the reactive contract subscribed to, as the Reactive Network would.
    function _deliver(Vm.Log[] memory logs) internal {
        for (uint256 i = 0; i < logs.length; i++) {
            Vm.Log memory l = logs[i];
            if (l.topics.length == 0) continue;
            bool sub = (l.emitter == address(agg) && uint256(l.topics[0]) == reactive.ANSWER_UPDATED_TOPIC())
                || (l.emitter == address(vault));
            if (!sub) continue;
            vm.prank(SYSTEM_ADDR);
            reactive.react(_rec(l));
        }
    }

    /// @dev New Chainlink round, delivered to the reactive contract.
    function _price(int256 answer) internal {
        vm.recordLogs();
        agg.push(answer);
        _deliver(vm.getRecordedLogs());
    }

    function _inject(bytes memory payload, address sender) internal pure returns (bytes memory out) {
        out = bytes.concat(payload);
        assembly {
            mstore(add(out, 36), sender)
        }
    }

    /// @dev Delivers callback `i` through the proxy and feeds the vault's logs back to the reactive contract.
    function _callback(uint256 i) internal returns (Vm.Log[] memory logs) {
        MockSystem.Cb memory c = sys.cb(i);
        vm.recordLogs();
        vm.prank(address(proxy));
        (bool ok, bytes memory ret) = c.recipient.call{gas: c.gasLimit}(_inject(c.payload, c.requester));
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        logs = vm.getRecordedLogs();
        _deliver(logs);
    }

    function _skipReason(Vm.Log[] memory logs) internal view returns (string memory) {
        bytes32 t = keccak256("RebalanceSkipped(bytes32,string)");
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter == address(vault) && logs[i].topics[0] == t) return abi.decode(logs[i].data, (string));
        }
        return "";
    }

    function _rebalanced(Vm.Log[] memory logs) internal view returns (bool) {
        bytes32 t = keccak256("Rebalanced(bytes32,uint256,bool,uint256,uint256,uint256,uint256,int256,uint256)");
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter == address(vault) && logs[i].topics[0] == t) return true;
        }
        return false;
    }

    function _lastDecision(Vm.Log[] memory logs) internal view returns (uint8 code) {
        bytes32 t = keccak256("PolicyDecision(bytes32,uint8,uint256,int256)");
        code = 255;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter == address(reactive) && logs[i].topics[0] == t) {
                (code,,) = abi.decode(logs[i].data, (uint8, uint256, int256));
            }
        }
    }

    function _priceDecision(int256 answer, uint256 updatedAt) internal returns (uint8) {
        vm.recordLogs();
        agg.push(answer, updatedAt);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        vm.recordLogs();
        _deliver(logs);
        return _lastDecision(vm.getRecordedLogs());
    }

    // ---------------------------------------------------------------- wiring

    function test_subscribesToAggregatorNotProxy() public view {
        assertEq(sys.subCount(), 4);
        MockSystem.Sub memory s = sys.sub(0);
        assertEq(s.contractAddr, address(agg));
        assertEq(s.chainId, DEST_CHAIN);
        assertEq(s.topic0, uint256(keccak256("AnswerUpdated(int256,uint256,uint256)")));
        assertEq(reactive.aggregator(), address(agg));
        for (uint256 i = 1; i < 4; i++) {
            assertEq(sys.sub(i).contractAddr, address(vault));
        }
    }

    // ---------------------------------------------------------------- normal rebalance

    function test_normalRebalance_priceUp_sellsEthBackToTarget() public {
        assertApproxEqAbs(vault.currentWeightBps(), 5000, 1);
        _price(P0 * 1012 / 1000); // +1.2%: weight ~5030
        assertEq(sys.cbCount(), 1, "callback requested");
        assertTrue(reactive.pending());

        Vm.Log[] memory logs = _callback(0);
        assertTrue(_rebalanced(logs), "rebalanced");
        assertApproxEqAbs(vault.currentWeightBps(), 5000, 2);
        assertFalse(reactive.pending(), "Holdings mirrored, pending cleared");
        assertEq(reactive.ethBal(), kETH.balanceOf(address(vault)));
        assertEq(reactive.usdBal(), kUSD.balanceOf(address(vault)));
        assertEq(vault.rebalanceCount(), 1);
    }

    function test_normalRebalance_priceDown_buysEth() public {
        _price(P0 * 988 / 1000);
        assertEq(sys.cbCount(), 1);
        uint256 ethBefore = kETH.balanceOf(address(vault));
        assertTrue(_rebalanced(_callback(0)));
        assertGt(kETH.balanceOf(address(vault)), ethBefore);
        assertApproxEqAbs(vault.currentWeightBps(), 5000, 2);
    }

    function test_inBandMoveRequestsNothing() public {
        _price(P0 * 1002 / 1000); // +0.2%: weight +5 bps, band 10
        assertEq(sys.cbCount(), 0);
        assertEq(reactive.lastAnswer(), P0 * 1002 / 1000);
    }

    function test_fullLoop_tenRounds_noKeeper() public {
        int256 p = P0;
        for (uint256 i = 0; i < 10; i++) {
            vm.warp(block.timestamp + 120);
            p = i % 2 == 0 ? p * 1015 / 1000 : p * 985 / 1000;
            _price(p);
            assertEq(sys.cbCount(), i + 1);
            assertTrue(_rebalanced(_callback(i)));
            assertTrue(OracleMath.inBand(vault.currentWeightBps(), 5000, 10));
        }
        assertEq(vault.rebalanceCount(), 10);
    }

    // ---------------------------------------------------------------- stale price

    function test_stale_reactiveRefusesOldAnswer() public {
        uint8 code = _priceDecision(P0 * 1012 / 1000, block.timestamp - 3601);
        assertEq(code, reactive.CODE_STALE());
        assertEq(sys.cbCount(), 0);
    }

    function test_stale_vaultSkipsWhenFeedWentStale() public {
        _price(P0 * 1012 / 1000);
        assertEq(sys.cbCount(), 1);
        vm.warp(block.timestamp + 3601); // callback lands after the feed went stale
        Vm.Log[] memory logs = _callback(0);
        assertEq(_skipReason(logs), "stale");
        assertEq(vault.rebalanceCount(), 0);
        assertFalse(reactive.pending(), "skip clears pending");
    }

    function test_stale_poolRefusesToTrade() public {
        vm.warp(block.timestamp + 3601);
        vm.expectRevert();
        pool.quote(true, 1 ether);
    }

    // ---------------------------------------------------------------- price spike

    function test_spike_reactiveRefusesJump() public {
        uint8 code = _priceDecision(P0 * 125 / 100, block.timestamp); // +25% in one round
        assertEq(code, reactive.CODE_SPIKE());
        assertEq(sys.cbCount(), 0);
        assertEq(reactive.lastAnswer(), P0 * 125 / 100, "remembers the new level");
        // The next normal round from the new level is not a spike.
        uint8 next = _priceDecision(P0 * 1255 / 1000, block.timestamp);
        assertEq(next, reactive.CODE_REQUEST());
    }

    function test_spike_vaultRefusesRoundOverRoundJump() public {
        _price(P0 * 1012 / 1000);
        agg.push(P0 * 130 / 100); // feed spikes before the callback lands
        Vm.Log[] memory logs = _callback(0);
        assertEq(_skipReason(logs), "spike");
        assertEq(vault.rebalanceCount(), 0);
    }

    function test_spike_vaultRefusesMoveSinceDecision() public {
        _price(P0 * 1012 / 1000);
        agg.push(P0 * 1024 / 1000); // +1.2% more: each round fine, but 2.4% from what Lasna decided on
        agg.push(P0 * 1036 / 1000);
        Vm.Log[] memory logs = _callback(0);
        assertEq(_skipReason(logs), "moved-since-decision");
    }

    function test_spike_vaultRefusesWhenHistoryUnreadable() public {
        _price(P0 * 1012 / 1000);
        agg.setBreakHistory(true);
        assertEq(_skipReason(_callback(0)), "no-prev-round");
    }

    // ---------------------------------------------------------------- forged callbacks

    function test_forged_directCallReverts() public {
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, address(this), address(proxy)));
        vault.rebalance(address(reactive), bytes32(uint256(1)), 1, P0, block.timestamp);
    }

    function test_forged_wrongReactiveSenderReverts() public {
        address imposter = makeAddr("imposter");
        vm.prank(address(proxy));
        vm.expectRevert(abi.encodeWithSelector(AbstractCallback.CallbackNotAuthorized.selector, imposter, address(reactive)));
        vault.rebalance(imposter, bytes32(uint256(1)), 1, P0, block.timestamp);
    }

    function test_forged_reactCallableOnlyBySystem() public {
        IReactive.LogRecord memory r;
        r.chainId = DEST_CHAIN;
        r.contractAddress = address(agg);
        r.topic0 = reactive.ANSWER_UPDATED_TOPIC();
        r.topic1 = uint256(P0 * 2);
        r.data = abi.encode(block.timestamp);
        vm.expectRevert();
        reactive.react(r);
    }

    function test_forged_logFromOtherEmitterIgnored() public {
        IReactive.LogRecord memory r;
        r.chainId = DEST_CHAIN;
        r.contractAddress = makeAddr("fakeAggregator");
        r.topic0 = reactive.ANSWER_UPDATED_TOPIC();
        r.topic1 = uint256(P0 * 1012 / 1000);
        r.data = abi.encode(block.timestamp);
        vm.prank(SYSTEM_ADDR);
        reactive.react(r);
        assertEq(sys.cbCount(), 0);
        assertEq(reactive.lastAnswer(), P0);
    }

    // ---------------------------------------------------------------- replay

    function test_replay_secondDeliveryTradesNothing() public {
        _price(P0 * 1012 / 1000);
        assertTrue(_rebalanced(_callback(0)));
        uint256 e = kETH.balanceOf(address(vault));
        uint256 u = kUSD.balanceOf(address(vault));

        assertEq(_skipReason(_callback(0)), "cooldown"); // same callback, same block
        vm.warp(block.timestamp + 31);
        assertEq(_skipReason(_callback(0)), "in-band"); // after cooldown: already balanced
        assertEq(kETH.balanceOf(address(vault)), e);
        assertEq(kUSD.balanceOf(address(vault)), u);
        assertEq(vault.rebalanceCount(), 1);
    }

    function test_pendingBlocksDuplicateRequests() public {
        _price(P0 * 1012 / 1000);
        uint8 code = _priceDecision(P0 * 1020 / 1000, block.timestamp);
        assertEq(code, reactive.CODE_PENDING());
        assertEq(sys.cbCount(), 1);
    }

    // ---------------------------------------------------------------- policy + math

    function test_policyBounds() public {
        KairosVaultV3.Policy memory p = _vaultPolicy();
        p.bandBps = 4;
        vm.expectRevert(KairosVaultV3.PolicyOutOfBounds.selector);
        vault.setPolicy(p);
        p = _vaultPolicy();
        p.maxPriceAgeSec = 59;
        vm.expectRevert(KairosVaultV3.PolicyOutOfBounds.selector);
        vault.setPolicy(p);
        p = _vaultPolicy();
        p.maxDeviationBps = 9;
        vm.expectRevert(KairosVaultV3.PolicyOutOfBounds.selector);
        vault.setPolicy(p);
    }

    function test_policyMirroredToReactive() public {
        KairosVaultV3.Policy memory p = _vaultPolicy();
        p.targetWeightBps = 6000;
        p.bandBps = 25;
        vm.recordLogs();
        vault.setPolicy(p);
        _deliver(vm.getRecordedLogs());
        (uint16 t, uint16 b,,,,,) = reactive.policy();
        assertEq(t, 6000);
        assertEq(b, 25);
    }

    function test_pausedVaultSkips() public {
        _price(P0 * 1012 / 1000);
        vault.setPaused(true);
        assertEq(_skipReason(_callback(0)), "paused");
    }

    function test_withdrawStillWorksWhileFeedStale() public {
        vm.warp(block.timestamp + 10 days);
        uint256 shares = vault.balanceOf(address(this));
        (uint256 e, uint256 u) = vault.withdraw(shares, 0, 0, address(this));
        assertGt(e, 0);
        assertGt(u, 0);
    }

    function testFuzz_solveLandsInBand(uint256 eth, uint256 usd, uint256 price, uint16 target) public pure {
        eth = bound(eth, 1e15, 1e24);
        usd = bound(usd, 1e15, 1e27);
        price = bound(price, 100e8, 10_000e8);
        target = uint16(bound(target, 1000, 9000));
        uint256 scale = 1e8;
        uint256 fee = 30;
        (bool sellEth, uint256 x) = OracleMath.solve(eth, usd, price, scale, target, fee);
        uint256 out = OracleMath.quote(sellEth, x, price, scale) * (10_000 - fee) / 10_000;
        if (sellEth) {
            vm.assume(x <= eth);
            eth -= x;
            usd += out;
        } else {
            vm.assume(x <= usd);
            usd -= x;
            eth += out;
        }
        uint256 w = OracleMath.ethWeightBps(eth, usd, price, scale);
        assertApproxEqAbs(w, target, 2);
    }
}
