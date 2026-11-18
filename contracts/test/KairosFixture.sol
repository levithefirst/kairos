// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {RebalancingVault} from "../src/RebalancingVault.sol";
import {Test, Vm} from "forge-std/Test.sol";
import {IReactive} from "reactive-lib/interfaces/IReactive.sol";

import {DemoToken} from "../src/DemoToken.sol";
import {KairosVault} from "../src/KairosVault.sol";
import {KairosReactive} from "../src/KairosReactive.sol";
import {KairosSkewer} from "../src/KairosSkewer.sol";
import {IUniswapV2PairLike, IUniswapV2FactoryLike} from "../src/interfaces/IUniswapV2.sol";
import {MockSystem} from "./mocks/MockSystem.sol";
import {MockCallbackProxy} from "./mocks/MockCallbackProxy.sol";

/// @notice Shared setup: real Uniswap v2-core factory + pair (0.5.16 artifacts), MockSystem etched at
///         0x8888…8888, a mock callback proxy, and the full Kairos stack wired as on testnet.
abstract contract KairosFixture is Test {
    address internal constant SYSTEM_ADDR = 0x8888888888888888888888888888888888888888;
    uint256 internal constant DEST_CHAIN = 84532;
    uint64 internal constant GAS_LIMIT = 600_000;

    DemoToken internal kETH;
    DemoToken internal kUSD;
    IUniswapV2FactoryLike internal factory;
    IUniswapV2PairLike internal pair;
    MockSystem internal sys;
    MockCallbackProxy internal proxy;
    KairosVault internal vault;
    KairosReactive internal reactive;
    KairosSkewer internal skewer;

    bool internal ethIs0;
    uint256 internal txCounter;

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        kETH = new DemoToken("Kairos Demo ETH", "kETH", address(this));
        kUSD = new DemoToken("Kairos Demo USD", "kUSD", address(this));

        factory = IUniswapV2FactoryLike(deployCode("out/UniswapV2Factory.sol/UniswapV2Factory.json", abi.encode(address(this))));
        pair = IUniswapV2PairLike(factory.createPair(address(kETH), address(kUSD)));
        ethIs0 = pair.token0() == address(kETH);
        _seedPool(1_000 ether, 3_000_000 ether);

        vm.etch(SYSTEM_ADDR, address(new MockSystem()).code);
        sys = MockSystem(payable(SYSTEM_ADDR));
        proxy = new MockCallbackProxy();

        // The vault's callback sender is immutable, so the reactive address must be known first. On testnet
        // deploy.ts precomputes it from the deployer's Lasna nonce; here we pin it with deployCodeTo, which still
        // runs the real constructor (subscriptions, immutables) at that address.
        address predicted = makeAddr("KairosReactive");
        vault = new KairosVault(address(proxy), predicted, address(pair), _vaultPolicy());
        kETH.mint(address(this), 10 ether);
        kUSD.mint(address(this), 30_000 ether);
        kETH.approve(address(vault), type(uint256).max);
        kUSD.approve(address(vault), type(uint256).max);
        vault.deposit(_amt0(10 ether, 30_000 ether), _amt1(10 ether, 30_000 ether), 0, address(this));

        deployCodeTo(
            "out/KairosReactive.sol/KairosReactive.json",
            abi.encode(
                DEST_CHAIN,
                address(pair),
                address(vault),
                _reactivePolicy(),
                GAS_LIMIT,
                vault.token0().balanceOf(address(vault)),
                vault.token1().balanceOf(address(vault))
            ),
            predicted
        );
        reactive = KairosReactive(payable(predicted));
        require(reactive.vault() == address(vault) && reactive.owner() == address(this), "reactive wiring");

        skewer = new KairosSkewer(address(pair), address(kETH), address(kUSD), 800, 10);
        kETH.grantRole(kETH.MINTER_ROLE(), address(skewer));
        kUSD.grantRole(kUSD.MINTER_ROLE(), address(skewer));
    }

    // ---- policy defaults ----
    function _vaultPolicy() internal pure virtual returns (RebalancingVault.Policy memory) {
        return RebalancingVault.Policy({
            targetWeightBps: 5000,
            bandBps: 150,
            maxSlippageBps: 100,
            maxTradeBps: 2500,
            cooldownSec: 3
        });
    }

    function _reactivePolicy() internal pure virtual returns (KairosReactive.Policy memory) {
        return KairosReactive.Policy({
            targetWeightBps: 5000,
            bandBps: 150,
            cooldownSec: 3,
            pendingTimeoutSec: 20,
            minTradeValue: 0
        });
    }

    // ---- helpers ----
    function _amt0(uint256 eth, uint256 usd) internal view returns (uint256) {
        return ethIs0 ? eth : usd;
    }

    function _amt1(uint256 eth, uint256 usd) internal view returns (uint256) {
        return ethIs0 ? usd : eth;
    }

    function _seedPool(uint256 eth, uint256 usd) internal {
        kETH.mint(address(pair), eth);
        kUSD.mint(address(pair), usd);
        pair.mint(address(this));
    }

    function _reserves() internal view returns (uint112 r0, uint112 r1) {
        (r0, r1,) = pair.getReserves();
    }

    function _bal() internal view returns (uint256 b0, uint256 b1) {
        b0 = vault.token0().balanceOf(address(vault));
        b1 = vault.token1().balanceOf(address(vault));
    }

    function _fakeTx() internal returns (uint256) {
        return uint256(keccak256(abi.encode("tx", ++txCounter)));
    }

    /// @dev Converts a recorded log into the LogRecord the Reactive Network would deliver.
    function _record(Vm.Log memory l, uint256 txHash, uint256 logIndex)
        internal
        view
        returns (IReactive.LogRecord memory r)
    {
        r.chainId = DEST_CHAIN;
        r.contractAddress = l.emitter;
        r.topic0 = l.topics.length > 0 ? uint256(l.topics[0]) : 0;
        r.topic1 = l.topics.length > 1 ? uint256(l.topics[1]) : 0;
        r.topic2 = l.topics.length > 2 ? uint256(l.topics[2]) : 0;
        r.topic3 = l.topics.length > 3 ? uint256(l.topics[3]) : 0;
        r.data = l.data;
        r.blockNumber = block.number;
        r.opCode = l.topics.length;
        r.txHash = txHash;
        r.logIndex = logIndex;
    }

    /// @dev Delivers every log in `logs` that the reactive contract subscribes to, in order.
    function _deliverAll(Vm.Log[] memory logs, uint256 txHash) internal {
        for (uint256 i = 0; i < logs.length; i++) {
            Vm.Log memory l = logs[i];
            if (l.topics.length == 0) continue;
            uint256 t0 = uint256(l.topics[0]);
            bool subscribed = (l.emitter == address(pair) && t0 == reactive.SYNC_TOPIC())
                || (
                    l.emitter == address(vault)
                        && (
                            t0 == reactive.HOLDINGS_TOPIC() || t0 == reactive.SKIPPED_TOPIC()
                                || t0 == reactive.POLICY_TOPIC()
                        )
                );
            if (!subscribed) continue;
            vm.prank(SYSTEM_ADDR);
            reactive.react(_record(l, txHash, i));
        }
    }

    /// @dev Calls skew() and delivers its logs to react(). Returns the origin tx hash used.
    function _skewAndReact() internal returns (uint256 originTx) {
        originTx = _fakeTx();
        vm.recordLogs();
        skewer.skew();
        _deliverAll(vm.getRecordedLogs(), originTx);
    }

    /// @dev Simulates the network: injects the reactive address into the first payload argument and
    ///      calls the vault from the callback proxy. Returns the recorded logs of that callback tx.
    function _deliverCallback(uint256 index) internal returns (Vm.Log[] memory logs, uint256 gasUsed) {
        MockSystem.Cb memory c = sys.cb(index);
        bytes memory payload = _inject(c.payload, c.requester);
        vm.recordLogs();
        vm.prank(address(proxy));
        uint256 g = gasleft();
        (bool ok, bytes memory ret) = c.recipient.call{gas: c.gasLimit}(payload);
        gasUsed = g - gasleft();
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        logs = vm.getRecordedLogs();
    }

    function _inject(bytes memory payload, address sender) internal pure returns (bytes memory out) {
        out = bytes.concat(payload); // copy
        assembly {
            mstore(add(out, 36), sender)
        }
    }

    function _weight() internal view returns (uint256) {
        return vault.currentWeightBps();
    }
}
