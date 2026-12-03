// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Test, console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {KairosVaultMainnet} from "../../src/mainnet/KairosVaultMainnet.sol";
import {MainnetRebalancingVault} from "../../src/mainnet/MainnetRebalancingVault.sol";

interface IRouter {
    function swapExactETHForTokens(uint256 minOut, address[] calldata path, address to, uint256 deadline)
        external
        payable
        returns (uint256[] memory);
    function swapExactTokensForTokens(uint256, uint256, address[] calldata, address, uint256)
        external
        returns (uint256[] memory);
    function getAmountsOut(uint256, address[] calldata) external view returns (uint256[] memory);
}

interface IWETH {
    function deposit() external payable;
    function approve(address, uint256) external returns (bool);
}

interface IProxy {
    function depositTo(address) external payable;
    function debt(address) external view returns (uint256);
}

/// @notice Full mainnet-mirror flow on a fork of Base (8453) and Arbitrum (42161) with the real pair, router and
///         callback proxy: buy the seed, deploy, deposit, push the pool, deliver the callback as the proxy.
///         Skipped unless BASE_FORK_RPC / ARB_FORK_RPC are set. Uses the deployer's real balance only on Base.
contract MainnetForkTest is Test {
    address constant DEPLOYER = 0xa71Ec4CE4E12b83D28E527e23F30cf13aD663910;
    address constant ROUTER = 0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24; // Uniswap V2 Router02 (Base + Arbitrum)
    address constant REACTIVE = address(0xBEEF); // stands in for the reactive contract (address injected by proxy)

    struct Net {
        string rpcEnv;
        address weth;
        address usdc;
        address pair;
        address proxy;
    }

    MainnetRebalancingVault.Policy policy = MainnetRebalancingVault.Policy({
        targetWeightBps: 5000, bandBps: 2, maxSlippageBps: 50, maxTradeBps: 5000, cooldownSec: 30
    });

    function testFork_Base() public {
        _run(Net("BASE_FORK_RPC", 0x4200000000000000000000000000000000000006,
            0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913, 0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C,
            0xCc780DdE33f56f55dE778D42c930959374a4a068), false);
    }

    function testFork_Arbitrum() public {
        _run(Net("ARB_FORK_RPC", 0x82aF49447D8a07e3bd95BD0d56f35241523fBab1,
            0xaf88d065e77c8cC2239327C5EDb3A432268e5831, 0xF64Dfe17C8b87F012FCf50FbDA1D62bfA148366a,
            0xaee8d2deBaB5bE353bfec167C58a549923892e11), true);
    }

    function _run(Net memory n, bool dealEth) internal {
        string memory rpc = vm.envOr(n.rpcEnv, string(""));
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(rpc);
        if (dealEth) vm.deal(DEPLOYER, 0.0032 ether); // Arbitrum leg after a ~$5 bridge
        uint256 seedEth = 0.00127 ether; // ≈ $2 per side
        uint256 startBal = DEPLOYER.balance;
        vm.startPrank(DEPLOYER);

        // 1) half the seed: ETH -> USDC through the canonical router, with a min output
        address[] memory path = new address[](2);
        path[0] = n.weth;
        path[1] = n.usdc;
        uint256 quoted = IRouter(ROUTER).getAmountsOut(seedEth, path)[1];
        uint256 g = gasleft();
        IRouter(ROUTER).swapExactETHForTokens{value: seedEth}(quoted * 995 / 1000, path, DEPLOYER, block.timestamp + 600);
        console2.log("gas swap ETH->USDC", g - gasleft());
        // 2) other half: wrap
        IWETH(n.weth).deposit{value: seedEth}();

        // 3) deploy vault
        g = gasleft();
        KairosVaultMainnet vault = new KairosVaultMainnet(n.proxy, REACTIVE, n.pair, policy);
        console2.log("gas deploy vault", g - gasleft());
        bool wethIs0 = address(vault.token0()) == n.weth;
        uint256 usdcBal = IERC20(n.usdc).balanceOf(DEPLOYER);
        IWETH(n.weth).approve(address(vault), seedEth);
        IERC20(n.usdc).approve(address(vault), usdcBal);
        g = gasleft();
        (uint256 m0, uint256 m1) = wethIs0 ? (seedEth, usdcBal) : (usdcBal, seedEth);
        vault.deposit(m0, m1, 0, DEPLOYER);
        console2.log("gas deposit", g - gasleft());
        IProxy(n.proxy).depositTo{value: 0.0002 ether}(address(vault));
        (bool ok,) = address(vault).call{value: 0.0001 ether}("");
        assertTrue(ok);
        vm.stopPrank();
        console2.log("ETH spent (wei) incl. reserves", startBal - DEPLOYER.balance);
        console2.log("weight bps after deposit", vault.currentWeightBps());
        assertApproxEqAbs(vault.currentWeightBps(), 5000, 10);

        _moveAndCallback(vault, n, path, wethIs0);
    }

    function _moveAndCallback(KairosVaultMainnet vault, Net memory n, address[] memory path, bool wethIs0) internal {
        uint256 g;
        // 4) a natural-sized move: someone sells ~0.25% of pair WETH reserves
        address whale = address(0xA11CE);
        vm.deal(whale, 1000 ether);
        (uint112 r0, uint112 r1,) = vault.pair().getReserves();
        uint256 rWeth = wethIs0 ? r0 : r1;
        vm.startPrank(whale);
        IWETH(n.weth).deposit{value: rWeth / 400}();
        IWETH(n.weth).approve(ROUTER, type(uint256).max);
        IRouter(ROUTER).swapExactTokensForTokens(rWeth / 400, 0, path, whale, block.timestamp + 600);
        vm.stopPrank();
        uint256 wBefore = vault.currentWeightBps();
        console2.log("weight bps after pool move", wBefore);
        assertTrue(wBefore > 5000 + 2 || wBefore + 2 < 5000, "move must push the vault out of band");

        // 5) forged callbacks fail
        vm.expectRevert();
        vault.rebalance(REACTIVE, bytes32(uint256(1)), block.number, 0, 0);
        vm.prank(n.proxy);
        vm.expectRevert();
        vault.rebalance(address(0xBAD), bytes32(uint256(1)), block.number, 0, 0);

        // 6) the callback, delivered by the proxy with the reactive address injected
        vm.warp(block.timestamp + 31);
        vm.prank(n.proxy);
        g = gasleft();
        vault.rebalance(REACTIVE, bytes32(uint256(2)), block.number, r0, r1);
        uint256 used = g - gasleft();
        console2.log("gas rebalance callback", used);
        // Live lesson: the proxy spends ~80k of the relayer's gas limit before calling us, so with a 400k limit the
        // first mainnet callback ran out of gas. The deployed limit is 700k; keep ≥ 2x headroom over vault usage.
        assertLt(used * 2 + 80_000, 700_000);
        uint256 wAfter = vault.currentWeightBps();
        console2.log("weight bps after rebalance", wAfter);
        assertEq(vault.rebalanceCount(), 1);
        assertApproxEqAbs(wAfter, 5000, 2);

        // 7) the depositor can always exit
        uint256 shares = vault.balanceOf(DEPLOYER);
        vm.prank(DEPLOYER);
        vault.withdraw(shares, 0, 0, DEPLOYER);
        assertEq(vault.balanceOf(DEPLOYER), 0);
    }
}
