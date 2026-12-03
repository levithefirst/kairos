// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Vm} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {RebalancingVault} from "../src/RebalancingVault.sol";
import {KairosFixture} from "./KairosFixture.sol";
import {KairosVault} from "../src/KairosVault.sol";
import {KeeperVault} from "../src/KeeperVault.sol";
import {KairosSkewer} from "../src/KairosSkewer.sol";
import {DemoToken} from "../src/DemoToken.sol";
import {KairosMath} from "../src/lib/KairosMath.sol";
import {IUniswapV2PairLike, IUniswapV2FactoryLike} from "../src/interfaces/IUniswapV2.sol";

/// @dev ERC-20 whose transfers call back into the vault (a hostile token / hook). Records whether each re-entry
///      attempt succeeded and with which revert selector.
contract ReentrantToken is ERC20 {
    Vm internal constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    KairosVault public target;
    address public proxy;
    address public reactiveSender;
    bool public armed;
    uint256 public hits;
    bool public depositOk;
    bool public withdrawOk;
    bool public rebalanceOk;
    bytes4 public depositErr;
    bytes4 public withdrawErr;
    bytes4 public rebalanceErr;

    constructor() ERC20("Hostile", "HOST") {}

    function mint(address to, uint256 a) external {
        _mint(to, a);
    }

    function arm(KairosVault v, address proxy_, address reactive_) external {
        target = v;
        proxy = proxy_;
        reactiveSender = reactive_;
        armed = true;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (!armed || (from != address(target) && to != address(target))) return;
        armed = false; // attack once
        hits++;
        try target.deposit(1e6, 1e6, 0, address(this)) {
            depositOk = true;
        } catch (bytes memory e) {
            depositErr = bytes4(e);
        }
        try target.withdraw(1, 0, 0, address(this)) {
            withdrawOk = true;
        } catch (bytes memory e) {
            withdrawErr = bytes4(e);
        }
        vm.prank(proxy);
        try target.rebalance(reactiveSender, bytes32(uint256(0xbad)), 1, 0, 0) {
            rebalanceOk = true;
        } catch (bytes memory e) {
            rebalanceErr = bytes4(e);
        }
    }
}

/// @notice Edge cases: zero reserves, dust, max-uint, paused, stale / duplicate callbacks, reentrancy.
contract KairosEdgeTest is KairosFixture {
    bytes32 internal constant ORIGIN = bytes32(uint256(0xe0));
    address internal alice = makeAddr("alice");

    function _cb() internal {
        vm.prank(address(proxy));
        vault.rebalance(address(reactive), ORIGIN, 1, 0, 0);
    }

    function _push(bool sellEth, uint256 eth) internal {
        DemoToken t = sellEth ? kETH : kUSD;
        uint256 in_ = sellEth ? eth : eth * 3000;
        t.mint(address(pair), in_);
        (uint112 r0, uint112 r1) = _reserves();
        bool in0 = sellEth ? ethIs0 : !ethIs0;
        (uint256 rIn, uint256 rOut) = in0 ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        uint256 out = KairosMath.getAmountOut(in_, rIn, rOut);
        if (in0) pair.swap(0, out, address(0xdead1), "");
        else pair.swap(out, 0, address(0xdead1), "");
    }

    function _lastSkip(Vm.Log[] memory logs) internal pure returns (string memory r) {
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == RebalancingVault.RebalanceSkipped.selector) r = abi.decode(logs[i].data, (string));
        }
    }

    function _recordedCb() internal returns (string memory) {
        vm.recordLogs();
        _cb();
        return _lastSkip(vm.getRecordedLogs());
    }

    // ------------------------------------------------------------------ construction
    function test_constructor_zeroPairReverts() public {
        vm.expectRevert();
        new KairosVault(address(proxy), address(reactive), address(0), _vaultPolicy());
    }

    function test_constructor_zeroProxyOrSenderReverts() public {
        vm.expectRevert();
        new KairosVault(address(0), address(reactive), address(pair), _vaultPolicy());
        vm.expectRevert();
        new KairosVault(address(proxy), address(0), address(pair), _vaultPolicy());
    }

    function test_constructor_outOfBoundsPolicyReverts() public {
        RebalancingVault.Policy memory p = _vaultPolicy();
        p.maxTradeBps = 9000;
        vm.expectRevert(RebalancingVault.PolicyOutOfBounds.selector);
        new KairosVault(address(proxy), address(reactive), address(pair), p);
    }

    // ------------------------------------------------------------------ zero reserves
    function _emptyPairVault() internal returns (KairosVault v, DemoToken a, DemoToken b, IUniswapV2PairLike p) {
        a = new DemoToken("A", "A", address(this));
        b = new DemoToken("B", "B", address(this));
        p = IUniswapV2PairLike(factory.createPair(address(a), address(b)));
        v = new KairosVault(address(proxy), address(reactive), address(p), _vaultPolicy());
    }

    function test_zeroReserves_viewsDoNotRevert() public {
        (KairosVault v,,,) = _emptyPairVault();
        assertEq(v.currentWeightBps(), 0);
        (bool sell0, uint256 amountIn, uint256 amountOut,, uint256 w) = v.previewRebalance();
        assertEq(w, 0);
        assertEq(amountOut, 0);
        assertFalse(sell0 && amountIn > 0 && amountOut > 0);
    }

    function test_zeroReserves_emptyVaultCallbackSkips() public {
        (KairosVault v,,,) = _emptyPairVault();
        vm.recordLogs();
        vm.prank(address(proxy));
        v.rebalance(address(reactive), ORIGIN, 1, 0, 0);
        assertEq(v.rebalanceCount(), 0);
    }

    function test_zeroReserves_fundedVaultOnEmptyPoolNeverTrades() public {
        (KairosVault v, DemoToken a, DemoToken b, IUniswapV2PairLike p) = _emptyPairVault();
        a.mint(address(this), 1e18);
        b.mint(address(this), 1e18);
        a.approve(address(v), type(uint256).max);
        b.approve(address(v), type(uint256).max);
        v.deposit(1e18, 1e18, 0, address(this));
        vm.recordLogs();
        vm.prank(address(proxy));
        v.rebalance(address(reactive), ORIGIN, 1, 0, 0);
        assertEq(v.rebalanceCount(), 0, "no pool, no trade");
        (uint112 r0, uint112 r1,) = p.getReserves();
        assertEq(uint256(r0) + r1, 0, "pool untouched");
        assertEq(_lastSkip(vm.getRecordedLogs()), "dust");
    }

    // ------------------------------------------------------------------ dust
    function test_dust_firstDepositBelowMinimumReverts() public {
        (KairosVault v, DemoToken a, DemoToken b,) = _emptyPairVault();
        a.mint(address(this), 1e6);
        b.mint(address(this), 1e6);
        a.approve(address(v), type(uint256).max);
        b.approve(address(v), type(uint256).max);
        vm.expectRevert(RebalancingVault.ZeroAmount.selector);
        v.deposit(1000, 1000, 0, address(this)); // sqrt = 1000 = MINIMUM_SHARES: nothing left for the depositor
        vm.expectRevert(RebalancingVault.ZeroAmount.selector);
        v.deposit(0, 1e6, 0, address(this));
        vm.expectRevert(RebalancingVault.ZeroAmount.selector);
        v.deposit(1e6, 0, 0, address(this));
    }

    function test_dust_oneWeiDepositMintsNothingAndReverts() public {
        kETH.mint(alice, 10);
        kUSD.mint(alice, 10);
        vm.startPrank(alice);
        kETH.approve(address(vault), type(uint256).max);
        kUSD.approve(address(vault), type(uint256).max);
        vm.expectRevert(RebalancingVault.ZeroAmount.selector);
        vault.deposit(_amt0(1, 1), _amt1(1, 1), 0, alice);
        vm.stopPrank();
    }

    function test_dust_tinyVaultOutOfBandSkipsWithoutReverting() public {
        KairosVault tiny = new KairosVault(address(proxy), address(reactive), address(pair), _vaultPolicy());
        kETH.mint(address(this), 1e6);
        kUSD.mint(address(this), 1e9);
        kETH.approve(address(tiny), type(uint256).max);
        kUSD.approve(address(tiny), type(uint256).max);
        tiny.deposit(_amt0(1e5, 3e8), _amt1(1e5, 3e8), 0, address(this));
        _push(true, 100e18);
        vm.prank(address(proxy));
        tiny.rebalance(address(reactive), ORIGIN, 1, 0, 0); // must not revert, whatever it decides
        assertLe(tiny.rebalanceCount(), 1);
    }

    function test_dust_reactiveMinTradeValueGate() public {
        reactive.setGates(3, 20, uint128(1e30));
        _push(true, 100e18);
        (uint112 r0, uint112 r1) = _reserves();
        (uint8 code,) = reactive.previewDecision(r0, r1);
        assertEq(code, reactive.CODE_DUST());
    }

    // ------------------------------------------------------------------ max-uint
    function test_maxUint_firstDepositOverflowReverts() public {
        (KairosVault v,,,) = _emptyPairVault();
        vm.expectRevert();
        v.deposit(type(uint256).max, type(uint256).max, 0, address(this));
    }

    function test_maxUint_depositPullsOnlyTheRatioPart() public {
        kETH.mint(alice, 100e18);
        kUSD.mint(alice, 300_000e18);
        vm.startPrank(alice);
        kETH.approve(address(vault), type(uint256).max);
        kUSD.approve(address(vault), type(uint256).max);
        vault.deposit(_amt0(1e18, type(uint128).max), _amt1(1e18, type(uint128).max), 0, alice);
        vm.stopPrank();
        // alice offered 1 ETH and ~3.4e38 USD: she only pays the in-ratio part (about 3,000 kUSD), never the max
        assertApproxEqRel(kUSD.balanceOf(alice), 300_000e18 - 3_000e18, 0.02e18);
        assertApproxEqRel(kETH.balanceOf(alice), 99e18, 0.02e18);
    }

    function test_maxUint_withdrawMoreThanOwnedReverts() public {
        vm.expectRevert();
        vault.withdraw(type(uint256).max, 0, 0, address(this));
    }

    function test_maxUint_policyFieldsRejected() public {
        vm.expectRevert();
        vault.setTargetAndBand(type(uint16).max, type(uint16).max);
    }

    // ------------------------------------------------------------------ guards
    function test_withdraw_zeroSharesOrZeroReceiverReverts() public {
        vm.expectRevert(RebalancingVault.ZeroAmount.selector);
        vault.withdraw(0, 0, 0, address(this));
        vm.expectRevert(RebalancingVault.ZeroAddress.selector);
        vault.withdraw(1, 0, 0, address(0));
        vm.expectRevert(RebalancingVault.ZeroAddress.selector);
        vault.deposit(1e18, 1e18, 0, address(0));
    }

    function test_withdraw_minOutSlippageGuard() public {
        uint256 s = vault.balanceOf(address(this));
        vm.expectRevert(RebalancingVault.Slippage.selector);
        vault.withdraw(s / 2, type(uint256).max, 0, address(this));
    }

    function test_shares_areTransferableAndRedeemableByNewHolder() public {
        uint256 s = vault.balanceOf(address(this));
        vault.transfer(alice, s / 2);
        vm.prank(alice);
        (uint256 o0, uint256 o1) = vault.withdraw(s / 2, 0, 0, alice);
        assertGt(o0, 0);
        assertGt(o1, 0);
        assertEq(vault.balanceOf(alice), 0);
    }

    // ------------------------------------------------------------------ paused
    function test_paused_rebalanceSkipsAndDoesNotTrade() public {
        _push(true, 100e18);
        vault.setPaused(true);
        (uint256 b0, uint256 b1) = _bal();
        assertEq(_recordedCb(), "paused");
        (uint256 a0, uint256 a1) = _bal();
        assertEq(a0, b0);
        assertEq(a1, b1);
        assertEq(vault.rebalanceCount(), 0);
    }

    function test_paused_depositsAndWithdrawalsStillWork() public {
        vault.setPaused(true);
        kETH.mint(alice, 1e18);
        kUSD.mint(alice, 3000e18);
        vm.startPrank(alice);
        kETH.approve(address(vault), type(uint256).max);
        kUSD.approve(address(vault), type(uint256).max);
        (uint256 sh,,) = vault.deposit(_amt0(1e18, 3000e18), _amt1(1e18, 3000e18), 0, alice);
        vault.withdraw(sh, 0, 0, alice);
        vm.stopPrank();
        vault.withdraw(vault.balanceOf(address(this)), 0, 0, address(this));
    }

    function test_paused_unpauseResumesRebalancing() public {
        _push(true, 100e18);
        vault.setPaused(true);
        assertEq(_recordedCb(), "paused");
        vault.setPaused(false);
        vm.warp(block.timestamp + 10);
        _cb();
        assertEq(vault.rebalanceCount(), 1);
    }

    // ------------------------------------------------------------------ stale / duplicate callbacks
    function test_duplicate_secondCallbackSameOriginIsCooldownThenInBand() public {
        _push(true, 100e18);
        _cb();
        assertEq(vault.rebalanceCount(), 1);
        assertEq(_recordedCb(), "cooldown");
        vm.warp(block.timestamp + 70 minutes);
        assertEq(_recordedCb(), "in-band");
        assertEq(vault.rebalanceCount(), 1, "duplicates never trade twice");
    }

    function test_stale_callbackAfterMarketRevertedIsInBand() public {
        _push(true, 100e18);
        _push(false, 100e18); // market moved back before the callback landed
        if (KairosMath.inBand(_weight(), 5000, 150)) {
            assertEq(_recordedCb(), "in-band");
            assertEq(vault.rebalanceCount(), 0);
        }
    }

    function test_stale_executionUsesLiveReservesNotTheOnesTheCallbackSaw() public {
        _push(true, 100e18);
        (uint112 r0, uint112 r1) = _reserves();
        uint256 snap = vm.snapshotState();
        vm.prank(address(proxy));
        vault.rebalance(address(reactive), ORIGIN, 1, 1, 1); // absurd "seen" values
        (uint256 a0, uint256 a1) = _bal();
        vm.revertToState(snap);
        vm.prank(address(proxy));
        vault.rebalance(address(reactive), ORIGIN, 1, r0, r1); // the true ones
        (uint256 c0, uint256 c1) = _bal();
        assertEq(a0, c0);
        assertEq(a1, c1);
    }

    function test_cooldown_blocksBackToBackThenAllows() public {
        vault.setPolicy(RebalancingVault.Policy(5000, 150, 100, 2500, 60));
        _push(true, 100e18);
        _cb();
        _push(true, 100e18);
        assertEq(_recordedCb(), "cooldown");
        vm.warp(block.timestamp + 61);
        _cb();
        assertEq(vault.rebalanceCount(), 2);
    }

    function test_maxTradeCap_partialStepMovesTowardTargetOnly() public {
        vault.setPolicy(RebalancingVault.Policy(5000, 150, 100, 100, 0)); // cap 1% of value
        _push(true, 100e18);
        uint256 w0 = _weight();
        _cb();
        uint256 w1 = _weight();
        assertEq(vault.rebalanceCount(), 1);
        assertLt(w1 > 5000 ? w1 - 5000 : 5000 - w1, w0 > 5000 ? w0 - 5000 : 5000 - w0, "closer");
        assertFalse(KairosMath.inBand(w1, 5000, 150), "capped: still out of band, needs another step");
    }

    function test_extremePush_isSkippedOnSlippageOrTradesWithinBound() public {
        _push(true, 800e18); // 80% of the ETH reserve in one swap
        (,, uint256 amountOut, uint256 minOut,) = vault.previewRebalance();
        string memory reason = _recordedCb();
        if (vault.rebalanceCount() == 0) {
            assertTrue(amountOut < minOut || bytes(reason).length > 0, "skipped for a stated reason");
        }
    }

    // ------------------------------------------------------------------ reentrancy
    function _hostileStack() internal returns (ReentrantToken h, KairosVault v) {
        h = new ReentrantToken();
        IUniswapV2PairLike p = IUniswapV2PairLike(factory.createPair(address(h), address(kUSD)));
        h.mint(address(p), 1_000e18);
        kUSD.mint(address(p), 3_000_000e18);
        p.mint(address(this));
        v = new KairosVault(address(proxy), address(reactive), address(p), _vaultPolicy());
        h.mint(address(this), 10e18);
        kUSD.mint(address(this), 30_000e18);
        h.approve(address(v), type(uint256).max);
        kUSD.approve(address(v), type(uint256).max);
        h.mint(address(h), 100e18);
        kUSD.mint(address(h), 100_000e18);
    }

    function _depositHostile(ReentrantToken h, KairosVault v, uint256 eth, uint256 usd) internal {
        bool hostile0 = v.pair().token0() == address(h);
        v.deposit(hostile0 ? eth : usd, hostile0 ? usd : eth, 0, address(this));
    }

    function _assertReentryBlocked(ReentrantToken h) internal view {
        assertEq(h.hits(), 1, "hook fired");
        assertFalse(h.depositOk(), "re-entrant deposit blocked");
        assertFalse(h.withdrawOk(), "re-entrant withdraw blocked");
        assertFalse(h.rebalanceOk(), "re-entrant rebalance blocked");
        bytes4 g = ReentrancyGuard.ReentrancyGuardReentrantCall.selector;
        assertEq(h.depositErr(), g);
        assertEq(h.withdrawErr(), g);
        assertEq(h.rebalanceErr(), g);
    }

    function test_reentrancy_duringDepositPull() public {
        (ReentrantToken h, KairosVault v) = _hostileStack();
        h.arm(v, address(proxy), address(reactive));
        _depositHostile(h, v, 10e18, 30_000e18);
        _assertReentryBlocked(h);
        assertGt(v.balanceOf(address(this)), 0, "outer deposit still completed");
    }

    function test_reentrancy_duringWithdrawPayout() public {
        (ReentrantToken h, KairosVault v) = _hostileStack();
        _depositHostile(h, v, 10e18, 30_000e18);
        h.arm(v, address(proxy), address(reactive));
        v.withdraw(v.balanceOf(address(this)) / 2, 0, 0, address(this));
        _assertReentryBlocked(h);
    }

    function test_reentrancy_duringRebalanceTransfer() public {
        (ReentrantToken h, KairosVault v) = _hostileStack();
        _depositHostile(h, v, 10e18, 30_000e18);
        // push the vault out of band on its hostile pair
        IUniswapV2PairLike p = IUniswapV2PairLike(address(v.pair()));
        h.mint(address(p), 300e18);
        (uint112 r0, uint112 r1,) = p.getReserves();
        bool hostileIs0 = p.token0() == address(h);
        (uint256 rIn, uint256 rOut) = hostileIs0 ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        uint256 out = KairosMath.getAmountOut(300e18, rIn, rOut);
        if (hostileIs0) p.swap(0, out, address(0xdead1), "");
        else p.swap(out, 0, address(0xdead1), "");
        h.arm(v, address(proxy), address(reactive));
        vm.prank(address(proxy));
        v.rebalance(address(reactive), ORIGIN, 1, 0, 0);
        assertEq(v.rebalanceCount(), 1, "the outer rebalance still executed");
        _assertReentryBlocked(h);
    }

    // ------------------------------------------------------------------ KeeperVault + skewer edges
    function test_keeperVault_zeroKeeperReverts() public {
        vm.expectRevert(RebalancingVault.ZeroAddress.selector);
        new KeeperVault(address(pair), _vaultPolicy(), address(0));
    }

    function test_keeperVault_setKeeperOwnerOnlyAndEffective() public {
        KeeperVault kv = new KeeperVault(address(pair), _vaultPolicy(), makeAddr("k1"));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        kv.setKeeper(alice);
        kv.setKeeper(alice);
        assertEq(kv.keeper(), alice);
        vm.prank(makeAddr("k1"));
        vm.expectRevert(abi.encodeWithSelector(KeeperVault.NotKeeper.selector, makeAddr("k1")));
        kv.rebalance(1);
    }

    function test_skewer_constructorRejectsBadSkew() public {
        vm.expectRevert();
        new KairosSkewer(address(pair), address(kETH), address(kUSD), 0, 10);
        vm.expectRevert();
        new KairosSkewer(address(pair), address(kETH), address(kUSD), 5000, 10);
    }

    function test_skewer_secondSkewTooEarlyReverts() public {
        skewer.skew();
        vm.expectRevert();
        skewer.skew();
        assertGt(skewer.secondsUntilNextSkew(), 0);
        vm.warp(block.timestamp + 11);
        assertEq(skewer.secondsUntilNextSkew(), 0);
    }

    function test_nativeReserves_onlyOwnerWithdraws() public {
        vm.deal(address(vault), 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        vault.withdrawNative(payable(alice), 1 ether);
        (uint256 eth,) = vault.reserveHealth();
        assertEq(eth, 1 ether);
    }
}
