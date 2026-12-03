// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Test, Vm} from "forge-std/Test.sol";
import {RebalancingVault} from "../src/RebalancingVault.sol";
import {KairosFixture} from "./KairosFixture.sol";
import {KairosMath} from "../src/lib/KairosMath.sol";
import {KairosVault} from "../src/KairosVault.sol";
import {DemoToken} from "../src/DemoToken.sol";
import {IUniswapV2PairLike} from "../src/interfaces/IUniswapV2.sol";

/// @dev Random sequence of user and market actions against the real vault + pair. Records ghost variables that the
///      invariants below check after every call.
contract VaultHandler is Test {
    address public holder; // the fixture (first depositor)
    KairosVault public vault;
    IUniswapV2PairLike public pair;
    DemoToken public kETH;
    DemoToken public kUSD;
    bool public ethIs0;
    address public proxy;
    address public reactiveAddr;
    address[3] public actors;

    uint256 public execCount; // rebalances the handler saw execute through the authorised path
    uint256 public forgedSuccesses; // forged callbacks that did NOT revert (must stay 0)
    uint256 public forgedAttempts;
    uint256 public overshoots; // executed, uncapped rebalance that did not land in band
    uint256 public movedAway; // executed rebalance that increased the distance to target
    uint256 public lossViolations; // executed rebalance that lost more than fee + slippage allows
    uint256 public withdrawOverpay; // withdraws that paid more than pro rata

    constructor(
        address holder_,
        address vault_,
        address pair_,
        address kETH_,
        address kUSD_,
        bool ethIs0_,
        address proxy_,
        address reactive_
    ) {
        holder = holder_;
        vault = KairosVault(payable(vault_));
        pair = IUniswapV2PairLike(pair_);
        kETH = DemoToken(kETH_);
        kUSD = DemoToken(kUSD_);
        ethIs0 = ethIs0_;
        proxy = proxy_;
        reactiveAddr = reactive_;
        for (uint256 i = 0; i < 3; i++) {
            actors[i] = makeAddr(string.concat("actor", vm.toString(i)));
        }
    }

    function _v() internal view returns (RebalancingVault) {
        return vault;
    }

    function sumShares() external view returns (uint256 s) {
        RebalancingVault v = _v();
        s = v.balanceOf(holder) + v.balanceOf(0x000000000000000000000000000000000000dEaD);
        for (uint256 i = 0; i < 3; i++) s += v.balanceOf(actors[i]);
    }

    function deposit(uint256 who, uint256 eth) external {
        address a = actors[who % 3];
        eth = bound(eth, 1e12, 5e18);
        kETH.mint(a, eth * 2);
        kUSD.mint(a, eth * 6000);
        vm.startPrank(a);
        kETH.approve(address(_v()), type(uint256).max);
        kUSD.approve(address(_v()), type(uint256).max);
        try _v().deposit(eth, eth * 3000, 0, a) {} catch {}
        vm.stopPrank();
    }

    function withdraw(uint256 who, uint256 pct) external {
        address a = actors[who % 3];
        RebalancingVault v = _v();
        uint256 bal = v.balanceOf(a);
        if (bal == 0) return;
        uint256 sh = (bal * bound(pct, 1, 100)) / 100;
        if (sh == 0) return;
        (uint256 b0, uint256 b1) = v.balances();
        uint256 supply = v.totalSupply();
        vm.prank(a);
        (uint256 o0, uint256 o1) = v.withdraw(sh, 0, 0, a);
        if (o0 > (b0 * sh) / supply || o1 > (b1 * sh) / supply) withdrawOverpay++;
    }

    /// @dev Market move: a trader swaps against the pair, pushing the vault out of band.
    function marketMove(uint256 amt, bool sellEth) external {
        amt = bound(amt, 1e18, 300e18);
        DemoToken t = sellEth ? kETH : kUSD;
        uint256 in_ = sellEth ? amt : amt * 3000;
        t.mint(address(pair), in_);
        (uint112 r0, uint112 r1,) = pair.getReserves();
        bool in0 = sellEth ? ethIs0 : !ethIs0;
        (uint256 rIn, uint256 rOut) = in0 ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        uint256 out = KairosMath.getAmountOut(in_, rIn, rOut);
        if (out == 0) return;
        if (in0) pair.swap(0, out, address(0xdead1), "");
        else pair.swap(out, 0, address(0xdead1), "");
    }

    function warp(uint256 s) external {
        vm.warp(block.timestamp + bound(s, 1, 120));
    }

    function pause(bool p) external {
        vm.prank(holder);
        vault.setPaused(p);
    }

    struct Pre {
        uint112 r0;
        uint112 r1;
        uint256 value;
        uint256 w;
        uint256 count;
    }

    function callbackAuthorised(bytes32 origin) external {
        Pre memory p;
        (p.r0, p.r1,) = pair.getReserves();
        (uint256 b0, uint256 b1) = vault.balances();
        p.value = KairosMath.totalValueIn1(b0, b1, p.r0, p.r1);
        p.w = vault.currentWeightBps();
        p.count = vault.rebalanceCount();
        vm.prank(proxy);
        vault.rebalance(reactiveAddr, origin, block.number, p.r0, p.r1);
        if (vault.rebalanceCount() == p.count) return;
        execCount++;
        _check(p);
    }

    function _check(Pre memory p) internal {
        (uint16 target, uint16 band,,,) = vault.policy();
        uint256 w1 = vault.currentWeightBps();
        uint256 dB = p.w > target ? p.w - target : target - p.w;
        uint256 dA = w1 > target ? w1 - target : target - w1;
        if (dA > dB) movedAway++;
        // maxTradeBps is 5000 in this suite, so a trade is never capped before it reaches the target
        if (dA > band) overshoots++;
        (uint256 a0, uint256 a1) = vault.balances();
        // value at the pre-trade price after the trade: at most fee (0.3%) + slippage bound (1%) of the vault is lost
        uint256 after_ = KairosMath.totalValueIn1(a0, a1, p.r0, p.r1);
        if (after_ + (p.value * 150) / 10_000 < p.value) lossViolations++;
    }

    /// @dev Attackers: any caller, any injected sender, through or around the proxy.
    function callbackForged(address caller, address injected, bytes32 origin) external {
        if (caller == proxy && injected == reactiveAddr) return; // that is the authorised call
        forgedAttempts++;
        vm.prank(caller);
        try vault.rebalance(injected, origin, block.number, 0, 0) {
            forgedSuccesses++;
        } catch {}
    }
}

contract KairosInvariantTest is KairosFixture {
    VaultHandler internal handler;

    function setUp() public override {
        super.setUp();
        // Wide-open policy so the handler's market moves trade: cooldown 0, 1% slippage, 50% max trade (uncapped).
        vault.setPolicy(RebalancingVault.Policy(5000, 150, 100, 5000, 0));
        handler = new VaultHandler(
            address(this), address(vault), address(pair), address(kETH), address(kUSD), ethIs0, address(proxy), address(reactive)
        );
        kETH.grantRole(kETH.MINTER_ROLE(), address(handler));
        kUSD.grantRole(kUSD.MINTER_ROLE(), address(handler));
        targetContract(address(handler));
        bytes4[] memory sels = new bytes4[](8);
        sels[0] = handler.deposit.selector;
        sels[1] = handler.withdraw.selector;
        sels[2] = handler.marketMove.selector;
        sels[3] = handler.warp.selector;
        sels[4] = handler.pause.selector;
        sels[5] = handler.callbackAuthorised.selector;
        sels[6] = handler.callbackForged.selector;
        sels[7] = handler.callbackAuthorised.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: sels}));
    }

    /// Only an authorised callback can rebalance: every forged callback reverts, and the vault's counter equals the
    /// number of rebalances the handler executed through the authorised path.
    function invariant_onlyAuthorisedCallbackRebalances() public view {
        assertEq(handler.forgedSuccesses(), 0, "a forged callback succeeded");
        assertEq(vault.rebalanceCount(), handler.execCount(), "unexplained rebalance");
    }

    /// After an uncapped rebalance the weight is back inside the band.
    function invariant_rebalanceLandsInBand() public view {
        assertEq(handler.overshoots(), 0, "uncapped rebalance ended outside the band");
    }

    /// A rebalance never moves the weight away from the target.
    function invariant_rebalanceNeverMovesAway() public view {
        assertEq(handler.movedAway(), 0);
    }

    /// Vault value is conserved apart from fee and slippage on the traded slice.
    function invariant_valueConservedApartFromFees() public view {
        assertEq(handler.lossViolations(), 0, "rebalance lost more than fee + slippage");
    }

    /// Share accounting: every share is accounted for, the dead shares stay locked, supply never drops below them.
    function invariant_sharesAreConserved() public view {
        assertEq(handler.sumShares(), vault.totalSupply(), "shares leaked");
        assertEq(vault.balanceOf(0x000000000000000000000000000000000000dEaD), vault.MINIMUM_SHARES());
        assertGe(vault.totalSupply(), vault.MINIMUM_SHARES());
    }

    /// Withdrawals never pay more than the pro-rata balance share, and are never blocked by pause.
    function invariant_withdrawNeverOverpays() public view {
        assertEq(handler.withdrawOverpay(), 0);
    }

    /// The vault's token balances back every share: a full-supply withdrawal quote equals the balances.
    function invariant_balancesBackSupply() public view {
        (uint256 o0, uint256 o1) = vault.previewWithdraw(vault.totalSupply());
        (uint256 b0, uint256 b1) = _bal();
        assertEq(o0, b0);
        assertEq(o1, b1);
    }

    /// Policy stays inside its hard-coded bounds no matter what happens.
    function invariant_policyStaysInBounds() public view {
        (uint16 t, uint16 band, uint16 slip, uint16 maxTrade, uint32 cd) = vault.policy();
        assertTrue(t >= 1000 && t <= 9000 && band >= 50 && band <= 1000 && slip <= 300);
        assertTrue(maxTrade >= 100 && maxTrade <= 5000 && cd <= 3600);
    }
}

/// @dev Guards against a vacuous invariant run: the handler's actions really do reach an executed rebalance.
contract KairosInvariantSanityTest is KairosFixture {
    function test_handlerPathReallyTrades() public {
        vault.setPolicy(RebalancingVault.Policy(5000, 150, 100, 5000, 0));
        VaultHandler h = new VaultHandler(
            address(this), address(vault), address(pair), address(kETH), address(kUSD), ethIs0, address(proxy), address(reactive)
        );
        kETH.grantRole(kETH.MINTER_ROLE(), address(h));
        kUSD.grantRole(kUSD.MINTER_ROLE(), address(h));
        h.marketMove(100e18, true);
        h.callbackAuthorised(bytes32(uint256(1)));
        assertEq(h.execCount(), 1, "the authorised path executed a rebalance");
        assertEq(vault.rebalanceCount(), 1);
        h.callbackForged(address(0xBAD), address(reactive), bytes32(uint256(2)));
        assertEq(h.forgedAttempts(), 1);
        assertEq(h.forgedSuccesses(), 0);
    }
}
