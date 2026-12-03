// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Test, Vm, console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

interface IPairLike {
    function getReserves() external view returns (uint112, uint112, uint32);
    function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes calldata data) external;
    function token0() external view returns (address);
    function token1() external view returns (address);
    function sync() external;
}

interface IVaultLike {
    function rebalance(address reactiveSender, bytes32 originTx, uint256 originBlock, uint112 r0Seen, uint112 r1Seen) external;
    function balances() external view returns (uint256, uint256);
    function currentWeightBps() external view returns (uint256);
    function rebalanceCount() external view returns (uint256);
    function lastRebalanceAt() external view returns (uint256);
    function policy() external view returns (uint16, uint16, uint16, uint16, uint32);
}

/// @notice "Try to break it", run against a fork of the LIVE Base Sepolia deployment (real bytecode, real state).
///         Opt-in: set BREAK_IT_FORK_RPC (a Base Sepolia RPC URL). Without it every test is skipped, so the
///         default `forge test` and CI stay offline. No contract under src/ is changed.
contract BreakItForkTest is Test {
    address constant VAULT = 0x77cAc8D08f8a1e9B5748260be28374a60Cd5d1e5;
    address constant PAIR = 0xAebc90AD9703155161D85011979a3Db9A8d34E02;
    address constant PROXY = 0x476F44b11F5C942c58f4c8E3d0300E5710743585; // Reactive callback proxy, Base Sepolia
    address constant REACTIVE = 0x2DDcad31660466c428d561e2f9bE3A162b3c0627; // KairosReactive on Lasna

    bytes32 constant SKIPPED = keccak256("RebalanceSkipped(bytes32,string)");

    IVaultLike vault = IVaultLike(VAULT);
    IPairLike pair = IPairLike(PAIR);
    IERC20 t0;
    IERC20 t1;
    address attacker = makeAddr("attacker");
    bool forked;

    function setUp() public {
        string memory rpc = vm.envOr("BREAK_IT_FORK_RPC", string(""));
        if (bytes(rpc).length == 0) return;
        uint256 blk = vm.envOr("BREAK_IT_FORK_BLOCK", uint256(0));
        if (blk == 0) vm.createSelectFork(rpc);
        else vm.createSelectFork(rpc, blk);
        forked = true;
        t0 = IERC20(pair.token0());
        t1 = IERC20(pair.token1());
        // Leave the vault's own cooldown behind us, as any real attacker can.
        vm.warp(block.timestamp + 60);
    }

    modifier onlyFork() {
        if (!forked) vm.skip(true);
        _;
    }

    // --------------------------------------------------------------------------------------------
    // helpers
    // --------------------------------------------------------------------------------------------

    function _out(uint256 amountIn, uint256 rIn, uint256 rOut) internal pure returns (uint256) {
        uint256 a = amountIn * 997;
        return (a * rOut) / (rIn * 1000 + a);
    }

    /// @dev Attacker swaps `amountIn` of token1 (kETH) for token0, or token0 for token1 when `sell1` is false.
    function _swap(address who, bool sell1, uint256 amountIn) internal returns (uint256 got) {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        if (sell1) {
            got = _out(amountIn, r1, r0);
            vm.prank(who);
            t1.transfer(PAIR, amountIn);
            pair.swap(got, 0, who, "");
        } else {
            got = _out(amountIn, r0, r1);
            vm.prank(who);
            t0.transfer(PAIR, amountIn);
            pair.swap(0, got, who, "");
        }
    }

    /// @dev Value of (a0 token0, a1 token1) in token0 at the price r0/r1.
    function _value0(uint256 a0, uint256 a1, uint256 r0, uint256 r1) internal pure returns (uint256) {
        return a0 + (a1 * r0) / r1;
    }

    function _callback(bytes32 originTx) internal returns (bool skipped, string memory reason) {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        vm.recordLogs();
        vm.prank(PROXY);
        vault.rebalance(REACTIVE, originTx, block.number, r0, r1);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter == VAULT && logs[i].topics[0] == SKIPPED) {
                return (true, abi.decode(logs[i].data, (string)));
            }
        }
        return (false, "");
    }

    // --------------------------------------------------------------------------------------------
    // (a) manipulation / sandwich: push the price, let the real callback run, swap back
    // --------------------------------------------------------------------------------------------

    struct Sandwich {
        uint256 push;
        uint256 weightAfterPush;
        bool traded;
        bool skipped;
        string reason;
        int256 attackerPnl1; // starting token out minus in
        int256 vaultPnl0; // vault value change, in token0 at the pre-attack price
    }

    /// @dev One full sandwich: dump `push` of token1 (or of token0 when `dump1` is false), let the callback run,
    ///      swap everything back. Attacker PnL is measured in the token it started with.
    function _sandwich(bool dump1, uint256 push, bytes32 originTx) internal returns (Sandwich memory r) {
        (uint112 r0Start, uint112 r1Start,) = pair.getReserves();
        deal(address(dump1 ? t1 : t0), attacker, push);
        (uint256 vb0, uint256 vb1) = vault.balances();
        uint256 vaultBefore = _value0(vb0, vb1, r0Start, r1Start);
        // 1. front-run: dump one token (on the live network this swap is also what triggers KairosReactive)
        uint256 gotOther = _swap(attacker, dump1, push);
        r.push = push;
        r.weightAfterPush = vault.currentWeightBps();
        // 2. the Reactive callback lands
        uint256 countBefore = vault.rebalanceCount();
        (r.skipped, r.reason) = _callback(originTx);
        r.traded = vault.rebalanceCount() == countBefore + 1;
        // 3. back-run: swap everything back into the starting token
        uint256 back = _swap(attacker, !dump1, gotOther);
        r.attackerPnl1 = int256(back) - int256(push);
        (uint256 va0, uint256 va1) = vault.balances();
        r.vaultPnl0 = int256(_value0(va0, va1, r0Start, r1Start)) - int256(vaultBefore);
    }

    function test_a_sandwichSweep() public onlyFork {
        (uint112 r0Start, uint112 r1Start,) = pair.getReserves();
        uint256[7] memory pctOfReserve = [uint256(1), 2, 5, 10, 20, 40, 80];
        console2.log("reserves start (token0, token1):", r0Start, r1Start);
        for (uint256 k = 0; k < pctOfReserve.length; k++) {
            uint256 snap = vm.snapshotState();
            Sandwich memory r = _sandwich(true, (uint256(r1Start) * pctOfReserve[k]) / 100, keccak256(abi.encode("sandwich", k)));
            console2.log("--- push % of token1 reserve:", pctOfReserve[k]);
            console2.log("vault weight0 bps after push:", r.weightAfterPush);
            console2.log("vault traded:", r.traded);
            console2.log("vault skipped:", r.skipped, r.reason);
            console2.log("attacker PnL in token1 (wei):", r.attackerPnl1);
            console2.log("vault value change in token0 at pre-attack price (wei):", r.vaultPnl0);
            assertLt(r.attackerPnl1, 0, "sandwich must not profit the attacker");
            assertGe(r.vaultPnl0, 0, "sandwich must not cost the vault");
            vm.revertToState(snap);
        }
    }

    function test_a_sandwichSweep_otherDirection() public onlyFork {
        (uint112 r0Start,,) = pair.getReserves();
        uint256[7] memory pctOfReserve = [uint256(1), 2, 5, 10, 20, 40, 80];
        for (uint256 k = 0; k < pctOfReserve.length; k++) {
            uint256 snap = vm.snapshotState();
            Sandwich memory r = _sandwich(false, (uint256(r0Start) * pctOfReserve[k]) / 100, keccak256(abi.encode("up", k)));
            console2.log("--- push token0 % of reserve:", pctOfReserve[k]);
            console2.log("traded / skipped:", r.traded, r.skipped, r.reason);
            console2.log("attacker PnL in token0 (wei):", r.attackerPnl1);
            console2.log("vault value change in token0 (wei):", r.vaultPnl0);
            assertLt(r.attackerPnl1, 0, "sandwich must not profit the attacker");
            assertGe(r.vaultPnl0, 0, "sandwich must not cost the vault");
            vm.revertToState(snap);
        }
    }

    /// @dev An extreme push makes the vault's own trade exceed maxSlippageBps: it must skip, not trade.
    function test_a_extremePush_skipsOnSlippage() public onlyFork {
        (uint112 r0Start,,) = pair.getReserves();
        uint256 before = vault.rebalanceCount();
        Sandwich memory r = _sandwich(false, (uint256(r0Start) * 80) / 100, keccak256("extreme"));
        assertTrue(r.skipped, "expected RebalanceSkipped");
        assertEq(r.reason, "slippage");
        assertEq(vault.rebalanceCount(), before, "vault must not trade");
        assertEq(r.vaultPnl0, 0, "vault untouched");
    }

    // --------------------------------------------------------------------------------------------
    // (b) duplicate / replayed callback
    // --------------------------------------------------------------------------------------------

    /// @dev The same callback delivered twice (same originTx): the first rebalances, the replay is a no-op.
    function test_b_replayedCallback_isNoOp() public onlyFork {
        (, uint112 r1,) = pair.getReserves();
        deal(address(t1), attacker, uint256(r1) / 10);
        _swap(attacker, true, uint256(r1) / 10); // push the vault out of band
        bytes32 originTx = keccak256("replay");
        uint256 c0 = vault.rebalanceCount();
        (bool s1,) = _callback(originTx);
        assertFalse(s1, "first delivery should rebalance");
        assertEq(vault.rebalanceCount(), c0 + 1);
        (uint256 b0, uint256 b1) = vault.balances();

        // immediate replay: inside the cooldown
        (bool s2, string memory why2) = _callback(originTx);
        assertTrue(s2);
        assertEq(why2, "cooldown");
        // late replay (the Reactive Network once delivered a callback 70 min late): already in band
        vm.warp(block.timestamp + 70 minutes);
        (bool s3, string memory why3) = _callback(originTx);
        assertTrue(s3);
        assertEq(why3, "in-band");

        (uint256 a0, uint256 a1) = vault.balances();
        assertEq(vault.rebalanceCount(), c0 + 1, "replays never trade");
        assertEq(a0, b0);
        assertEq(a1, b1);
    }

    // --------------------------------------------------------------------------------------------
    // (c) callback from a non-Reactive sender
    // --------------------------------------------------------------------------------------------

    function test_c_callFromAnyAddress_reverts() public onlyFork {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        vm.prank(attacker);
        vm.expectRevert();
        vault.rebalance(REACTIVE, keccak256("forged"), block.number, r0, r1);
    }

    /// @dev Even through the real callback proxy, a callback requested by any other reactive contract reverts.
    function test_c_proxyWithWrongReactiveSender_reverts() public onlyFork {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        vm.prank(PROXY);
        vm.expectRevert();
        vault.rebalance(attacker, keccak256("forged"), block.number, r0, r1);
    }
}
