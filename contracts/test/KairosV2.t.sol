// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Vm} from "forge-std/Test.sol";
import {AbstractPayer} from "reactive-lib/base/AbstractPayer.sol";
import {IReactive} from "reactive-lib/interfaces/IReactive.sol";
import {KairosFixture} from "./KairosFixture.sol";
import {RebalancingVault} from "../src/RebalancingVault.sol";
import {KairosReactive} from "../src/KairosReactive.sol";
import {KeeperVault} from "../src/KeeperVault.sol";
import {KairosFaucet} from "../src/KairosFaucet.sol";
import {KairosMath} from "../src/lib/KairosMath.sol";

/// @notice v2: open share accounting, owner-set target/band mirrored to Lasna, keeper baseline, faucet, coverDebt edges.
contract KairosV2Test is KairosFixture {
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function _fund(address who, uint256 eth, uint256 usd) internal {
        kETH.mint(who, eth);
        kUSD.mint(who, usd);
        vm.startPrank(who);
        kETH.approve(address(vault), type(uint256).max);
        kUSD.approve(address(vault), type(uint256).max);
        vm.stopPrank();
    }

    // ================================================================ shares
    function test_firstDepositLocksMinimumShares() public view {
        // Fixture deposited 10 kETH + 30,000 kUSD as the first depositor.
        uint256 expected = _sqrt(10 ether * 30_000 ether);
        assertEq(vault.totalSupply(), expected);
        assertEq(vault.balanceOf(address(0xdEaD)), vault.MINIMUM_SHARES());
        assertEq(vault.balanceOf(address(this)), expected - vault.MINIMUM_SHARES());
    }

    function test_anyoneCanDeposit_inRatio_onlyRatioPartPulled() public {
        _fund(alice, 5 ether, 1_000_000 ether); // far more kUSD than the ratio needs
        (uint256 b0, uint256 b1) = _bal();
        uint256 supply = vault.totalSupply();
        vm.prank(alice);
        (uint256 shares, uint256 u0, uint256 u1) =
            vault.deposit(_amt0(5 ether, 1_000_000 ether), _amt1(5 ether, 1_000_000 ether), 0, alice);
        assertGt(shares, 0);
        assertEq(vault.balanceOf(alice), shares);
        // the binding side is kETH: 5 kETH used fully (± rounding up), kUSD only in ratio
        uint256 ethUsed = ethIs0 ? u0 : u1;
        uint256 usdUsed = ethIs0 ? u1 : u0;
        assertApproxEqAbs(ethUsed, 5 ether, 1);
        assertApproxEqRel(usdUsed, 15_000 ether, 1e12);
        // ratio preserved => weight unchanged (no price read)
        (uint256 a0, uint256 a1) = _bal();
        assertApproxEqRel(a0 * b1, a1 * b0, 1e10);
        assertEq(vault.totalSupply(), supply + shares);
    }

    function test_depositSlippageAndZeroGuards() public {
        _fund(alice, 1 ether, 3_000 ether);
        vm.startPrank(alice);
        vm.expectRevert(RebalancingVault.Slippage.selector);
        vault.deposit(_amt0(1 ether, 3_000 ether), _amt1(1 ether, 3_000 ether), type(uint256).max, alice);
        vm.expectRevert(RebalancingVault.ZeroAmount.selector);
        vault.deposit(0, 0, 0, alice);
        vm.expectRevert(RebalancingVault.ZeroAddress.selector);
        vault.deposit(1, 1, 0, address(0));
        vm.stopPrank();
    }

    function test_withdrawAfterRebalance_isProRata_andWorksWhilePaused() public {
        _fund(alice, 2 ether, 6_000 ether);
        vm.prank(alice);
        (uint256 shares,,) = vault.deposit(_amt0(2 ether, 6_000 ether), _amt1(2 ether, 6_000 ether), 0, alice);

        // A full Kairos loop in between: the vault swaps; alice's claim follows the vault, pro rata.
        _skewAndReact();
        _deliverCallback(0);
        assertEq(vault.rebalanceCount(), 1);

        vault.setPaused(true); // owner pause never blocks withdrawals
        (uint256 b0, uint256 b1) = _bal();
        uint256 supply = vault.totalSupply();
        vm.prank(alice);
        (uint256 o0, uint256 o1) = vault.withdraw(shares, 0, 0, bob);
        assertEq(o0, (shares * b0) / supply);
        assertEq(o1, (shares * b1) / supply);
        assertEq(vault.token0().balanceOf(bob), o0);
        assertEq(vault.token1().balanceOf(bob), o1);
        assertEq(vault.balanceOf(alice), 0);
    }

    function test_withdrawGuards_andOwnerCannotTakeOthersShares() public {
        _fund(alice, 1 ether, 3_000 ether);
        vm.prank(alice);
        (uint256 shares,,) = vault.deposit(_amt0(1 ether, 3_000 ether), _amt1(1 ether, 3_000 ether), 0, alice);
        vm.prank(alice);
        vm.expectRevert(RebalancingVault.Slippage.selector);
        vault.withdraw(shares, type(uint256).max, 0, alice);
        vm.prank(alice);
        vm.expectRevert(RebalancingVault.ZeroAmount.selector);
        vault.withdraw(0, 0, 0, alice);
        // The owner holds its own shares only; burning more than it owns reverts.
        uint256 own = vault.balanceOf(address(this));
        vm.expectRevert();
        vault.withdraw(own + shares, 0, 0, address(this));
    }

    /// @dev Deposit then immediately withdraw never returns more than was put in (no free value).
    function testFuzz_depositWithdrawRoundTripNoProfit(uint256 eth, uint256 usd) public {
        eth = bound(eth, 1e9, 1_000 ether);
        usd = bound(usd, 1e12, 3_000_000 ether);
        _fund(alice, eth, usd);
        vm.startPrank(alice);
        (uint256 shares, uint256 u0, uint256 u1) = vault.deposit(_amt0(eth, usd), _amt1(eth, usd), 0, alice);
        (uint256 o0, uint256 o1) = vault.withdraw(shares, 0, 0, alice);
        vm.stopPrank();
        assertLe(o0, u0);
        assertLe(o1, u1);
    }

    // ================================================================ target + band: owner-set, events, bounds
    function test_setTargetAndBand_emitsBoundsAndOwnerOnly() public {
        RebalancingVault.Policy memory p = _vaultPolicy();
        p.targetWeightBps = 6000;
        p.bandBps = 200;
        vm.expectEmit(false, false, false, true, address(vault));
        emit RebalancingVault.PolicyUpdated(p);
        vault.setTargetAndBand(6000, 200);
        (uint16 t, uint16 b,,,) = vault.policy();
        assertEq(t, 6000);
        assertEq(b, 200);

        vm.expectRevert(RebalancingVault.PolicyOutOfBounds.selector);
        vault.setTargetAndBand(999, 200);
        vm.expectRevert(RebalancingVault.PolicyOutOfBounds.selector);
        vault.setTargetAndBand(9001, 200);
        vm.expectRevert(RebalancingVault.PolicyOutOfBounds.selector);
        vault.setTargetAndBand(5000, 49);
        vm.expectRevert(RebalancingVault.PolicyOutOfBounds.selector);
        vault.setTargetAndBand(5000, 1001);
        vm.prank(alice);
        vm.expectRevert();
        vault.setTargetAndBand(5000, 150);
    }

    /// @dev One owner action on Base updates the policy on Lasna: the vault's PolicyUpdated is mirrored by react().
    function test_targetChange_mirroredToReactive_andLoopRebalancesToNewTarget() public {
        vm.recordLogs();
        vault.setTargetAndBand(6000, 200);
        uint256 tx1 = _fakeTx();
        vm.expectEmit(true, false, false, true, address(reactive));
        emit KairosReactive.PolicyMirrored(bytes32(tx1), 6000, 200);
        _deliverAll(vm.getRecordedLogs(), tx1);
        (uint16 t, uint16 b,,,) = reactive.policy();
        assertEq(t, 6000);
        assertEq(b, 200);

        // Vault sits at 50%: now out of band (target 60% ± 2%). The next Sync triggers a rebalance toward 60%.
        vm.warp(block.timestamp + 5);
        _skewAndReact();
        assertEq(sys.cbCount(), 1);
        _deliverCallback(0);
        uint256 w = _weight();
        assertTrue(KairosMath.inBand(w, 6000, 200), "rebalanced into the new band");
    }

    function test_mirrorRejectsOutOfBoundsPolicy() public {
        IReactive.LogRecord memory r;
        r.chainId = DEST_CHAIN;
        r.contractAddress = address(vault);
        r.topic0 = reactive.POLICY_TOPIC();
        r.data = abi.encode(uint16(9500), uint16(10), uint16(100), uint16(2500), uint32(3));
        vm.prank(SYSTEM_ADDR);
        reactive.react(r);
        (uint16 t, uint16 b,,,) = reactive.policy();
        assertEq(t, 5000, "unchanged");
        assertEq(b, 150, "unchanged");
    }

    // ================================================================ keeper baseline
    function test_keeperVault_onlyKeeper_sameSwap() public {
        address keeperBot = makeAddr("keeper");
        KeeperVault kv = new KeeperVault(address(pair), _vaultPolicy(), keeperBot);
        kETH.mint(address(this), 10 ether);
        kUSD.mint(address(this), 30_000 ether);
        kETH.approve(address(kv), type(uint256).max);
        kUSD.approve(address(kv), type(uint256).max);
        kv.deposit(_amt0(10 ether, 30_000 ether), _amt1(10 ether, 30_000 ether), 0, address(this));

        skewer.skew();
        assertFalse(KairosMath.inBand(kv.currentWeightBps(), 5000, 150));
        vm.expectRevert(abi.encodeWithSelector(KeeperVault.NotKeeper.selector, address(this)));
        kv.rebalance(block.number);
        vm.prank(keeperBot);
        kv.rebalance(block.number);
        assertEq(kv.rebalanceCount(), 1);
        assertTrue(KairosMath.inBand(kv.currentWeightBps(), 5000, 150));

        vm.prank(alice);
        vm.expectRevert();
        kv.setKeeper(alice);
    }

    // ================================================================ faucet
    function test_faucet_dripAndTimestampCooldown() public {
        KairosFaucet f = new KairosFaucet(kETH, kUSD);
        kETH.grantRole(kETH.MINTER_ROLE(), address(f));
        kUSD.grantRole(kUSD.MINTER_ROLE(), address(f));
        vm.prank(alice);
        f.drip();
        assertEq(kETH.balanceOf(alice), 1 ether);
        assertEq(kUSD.balanceOf(alice), 3_000 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(KairosFaucet.TooSoon.selector, block.timestamp + 1 hours));
        f.drip();
        vm.warp(block.timestamp + 1 hours);
        vm.prank(alice);
        f.drip();
        assertEq(kETH.balanceOf(alice), 2 ether);
    }

    // ================================================================ coverDebt edges (guest path can't die)
    function test_coverDebt_insufficientFundsRevertsAndKeepsDebt() public {
        vm.deal(address(vault), 0.001 ether);
        proxy.setDebt(address(vault), 0.005 ether);
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.InsufficientFunds.selector, 0.005 ether, 0.001 ether));
        vault.coverDebt();
        (, uint256 debt) = vault.reserveHealth();
        assertEq(debt, 0.005 ether, "debt untouched");
        // top up, then anyone can settle; a second call with no debt is a no-op
        vm.deal(address(vault), 0.01 ether);
        vm.prank(alice);
        vault.coverDebt();
        vault.coverDebt();
        (uint256 bal, uint256 d2) = vault.reserveHealth();
        assertEq(d2, 0);
        assertEq(bal, 0.005 ether);
    }

    function test_reactiveCoverDebt_repeatedAndPartialTopUps() public {
        sys.setDebt(address(reactive), 3 ether);
        vm.deal(address(reactive), 1 ether);
        vm.expectRevert();
        reactive.coverDebt();
        vm.deal(address(reactive), 3 ether);
        reactive.coverDebt();
        (, uint256 d) = reactive.reserveHealth();
        assertEq(d, 0);
        reactive.coverDebt(); // no-op
    }

    function _sqrt(uint256 x) internal pure returns (uint256 y) {
        if (x == 0) return 0;
        uint256 z = (x + 1) / 2;
        y = x;
        while (z < y) {
            y = z;
            z = (x / z + z) / 2;
        }
    }
}
