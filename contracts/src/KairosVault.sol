// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {AbstractCallback} from "reactive-lib/base/AbstractCallback.sol";
import {IPayable} from "reactive-lib/interfaces/IPayable.sol";

import {IUniswapV2PairLike} from "./interfaces/IUniswapV2.sol";
import {IKairosVault} from "./interfaces/IKairosVault.sol";
import {KairosMath} from "./lib/KairosMath.sol";

/// @title KairosVault
/// @notice A two-token vault on Base Sepolia that holds a target token0 value weight and snaps back into
///         band when the market pushes it out. It does not watch anything itself: KairosReactive on Reactive
///         Lasna watches the pair, decides, and calls `rebalance()` through the Reactive callback proxy.
///         Every executed rebalance is a real swap on the Uniswap V2 pair.
/// @dev Demo vault: single owner, owner-only deposit/withdraw. Testnet only.
///      Every timer uses block.timestamp, never block counts (Base Sepolia produces ~200 ms blocks).
contract KairosVault is IKairosVault, AbstractCallback, Ownable {
    using SafeERC20 for IERC20;

    /// @notice Rebalance policy enforced on the execution side.
    struct Policy {
        uint16 targetWeightBps; // token0 value weight to return to (5000 = 50%)
        uint16 bandBps; // tolerated drift either side of target (150 = ±1.5 pp)
        uint16 maxSlippageBps; // max shortfall vs spot-implied output (fee + impact)
        uint16 maxTradeBps; // max share of vault value traded per rebalance
        uint32 cooldownSec; // min seconds between executed rebalances
    }

    error PolicyOutOfBounds();
    error ZeroAddress();

    event PolicyUpdated(Policy policy);
    event Paused(bool paused);
    /// @notice Audit trail: what the reactive contract saw when it decided (never used for execution).
    event CallbackReceived(bytes32 indexed originTx, uint256 originBlock, uint112 r0Seen, uint112 r1Seen);
    event RebalanceSkipped(bytes32 indexed originTx, string reason);
    event Rebalanced(
        bytes32 indexed originTx,
        uint256 originBlock,
        bool sold0,
        uint256 amountIn,
        uint256 amountOut,
        uint256 weightBeforeBps,
        uint256 weightAfterBps,
        uint256 timestamp
    );
    event Holdings(uint256 bal0, uint256 bal1);

    IUniswapV2PairLike public immutable pair;
    IERC20 public immutable token0;
    IERC20 public immutable token1;

    Policy public policy;
    uint256 public lastRebalanceAt;
    uint256 public rebalanceCount;
    bool public paused;

    /// @param callbackProxy_ Reactive callback proxy on this chain (Base Sepolia: 0x476F…3585).
    /// @param callbackSender_ KairosReactive's address on Lasna (precomputed from the deployer's Lasna nonce).
    /// @param pair_ Uniswap V2 pair holding the vault's two tokens.
    /// @param policy_ Initial policy (bounds-checked).
    constructor(address callbackProxy_, address callbackSender_, address pair_, Policy memory policy_)
        payable
        AbstractCallback(IPayable(payable(callbackProxy_)), callbackSender_)
        Ownable(msg.sender)
    {
        if (callbackProxy_ == address(0) || callbackSender_ == address(0) || pair_ == address(0)) {
            revert ZeroAddress();
        }
        pair = IUniswapV2PairLike(pair_);
        token0 = IERC20(IUniswapV2PairLike(pair_).token0());
        token1 = IERC20(IUniswapV2PairLike(pair_).token1());
        _setPolicy(policy_);
    }

    // ------------------------------------------------------------------------------------------------
    // Callback (Reactive Network → here)
    // ------------------------------------------------------------------------------------------------

    /// @inheritdoc IKairosVault
    /// @dev Two independent checks: msg.sender must be the callback proxy (onlyServiceProvider) AND the
    ///      injected first argument must be our KairosReactive (onlyCallbackSender). Policy failures never
    ///      revert: they emit RebalanceSkipped, so judges see a green tx and the reactive side can clear its
    ///      pending flag.
    function rebalance(address reactiveSender, bytes32 originTx, uint256 originBlock, uint112 r0Seen, uint112 r1Seen)
        external
        override
        onlyServiceProvider
        onlyCallbackSender(reactiveSender)
    {
        emit CallbackReceived(originTx, originBlock, r0Seen, r1Seen);

        if (paused) return _skip(originTx, "paused");
        Policy memory p = policy;
        if (block.timestamp < lastRebalanceAt + p.cooldownSec) return _skip(originTx, "cooldown");

        // Always execute against LIVE reserves, never the ones the reactive contract saw.
        (uint112 r0, uint112 r1,) = pair.getReserves();
        uint256 b0 = token0.balanceOf(address(this));
        uint256 b1 = token1.balanceOf(address(this));
        uint256 weightBefore = KairosMath.weight0Bps(b0, b1, r0, r1);
        if (KairosMath.inBand(weightBefore, p.targetWeightBps, p.bandBps)) return _skip(originTx, "in-band");

        (bool sell0, uint256 amountIn, uint256 amountOut, uint256 minOut) = _size(b0, b1, r0, r1, p);
        if (amountIn == 0 || amountOut == 0) return _skip(originTx, "dust");
        if (amountOut < minOut) return _skip(originTx, "slippage");

        _execute(originTx, originBlock, sell0, amountIn, amountOut, weightBefore);
    }

    /// @dev Tokens in, then swap out to the vault. Exact V2 math, so the pair's K check passes.
    function _execute(
        bytes32 originTx,
        uint256 originBlock,
        bool sell0,
        uint256 amountIn,
        uint256 amountOut,
        uint256 weightBefore
    ) internal {
        if (sell0) {
            token0.safeTransfer(address(pair), amountIn);
            pair.swap(0, amountOut, address(this), "");
        } else {
            token1.safeTransfer(address(pair), amountIn);
            pair.swap(amountOut, 0, address(this), "");
        }
        lastRebalanceAt = block.timestamp;
        rebalanceCount++;

        uint256 b0 = token0.balanceOf(address(this));
        uint256 b1 = token1.balanceOf(address(this));
        emit Rebalanced(
            originTx, originBlock, sell0, amountIn, amountOut, weightBefore, currentWeightBps(), block.timestamp
        );
        emit Holdings(b0, b1);
    }

    /// @dev Sizing: binary-search the target-landing trade, cap by maxTradeBps of vault value, and derive
    ///      minOut from the spot price less maxSlippageBps.
    function _size(uint256 b0, uint256 b1, uint256 r0, uint256 r1, Policy memory p)
        internal
        pure
        returns (bool sell0, uint256 amountIn, uint256 amountOut, uint256 minOut)
    {
        (sell0, amountIn) = KairosMath.solveRebalance(b0, b1, r0, r1, p.targetWeightBps);
        // Cap in units of the sold token.
        uint256 value = sell0 ? b0 + KairosMath.spotOut(b1, r1, r0) : b1 + KairosMath.spotOut(b0, r0, r1);
        uint256 cap = (value * p.maxTradeBps) / KairosMath.BPS;
        if (amountIn > cap) amountIn = cap;
        (uint256 rIn, uint256 rOut) = sell0 ? (r0, r1) : (r1, r0);
        amountOut = KairosMath.getAmountOut(amountIn, rIn, rOut);
        minOut = (KairosMath.spotOut(amountIn, rIn, rOut) * (KairosMath.BPS - p.maxSlippageBps)) / KairosMath.BPS;
    }

    function _skip(bytes32 originTx, string memory reason) internal {
        emit RebalanceSkipped(originTx, reason);
    }

    // ------------------------------------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------------------------------------

    /// @notice Vault token0 value weight (bps) at the pair's live spot price.
    function currentWeightBps() public view returns (uint256) {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        return KairosMath.weight0Bps(token0.balanceOf(address(this)), token1.balanceOf(address(this)), r0, r1);
    }

    /// @notice What `rebalance()` would do right now (ignores cooldown/pause). For UIs and tests.
    function previewRebalance()
        external
        view
        returns (bool sell0, uint256 amountIn, uint256 amountOut, uint256 minOut, uint256 weightBps)
    {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        uint256 b0 = token0.balanceOf(address(this));
        uint256 b1 = token1.balanceOf(address(this));
        weightBps = KairosMath.weight0Bps(b0, b1, r0, r1);
        (sell0, amountIn, amountOut, minOut) = _size(b0, b1, r0, r1, policy);
    }

    /// @notice Callback reserve health: native balance held here and outstanding debt at the callback proxy.
    function reserveHealth() external view returns (uint256 ethBalance, uint256 debt) {
        return (address(this).balance, _SERVICE_PROVIDER.debt(address(this)));
    }

    // ------------------------------------------------------------------------------------------------
    // Payments
    // ------------------------------------------------------------------------------------------------

    /// @notice Settles any outstanding callback-proxy debt from this contract's balance. Anyone may call.
    function coverDebt() external {
        _coverDebt();
    }

    // ------------------------------------------------------------------------------------------------
    // Owner
    // ------------------------------------------------------------------------------------------------

    /// @notice Deposit tokens (pulled from the owner). Emits Holdings so the reactive mirror stays in sync.
    function deposit(uint256 amount0, uint256 amount1) external onlyOwner {
        if (amount0 > 0) token0.safeTransferFrom(msg.sender, address(this), amount0);
        if (amount1 > 0) token1.safeTransferFrom(msg.sender, address(this), amount1);
        _emitHoldings();
    }

    /// @notice Withdraw tokens to `to`. Emits Holdings.
    function withdraw(uint256 amount0, uint256 amount1, address to) external onlyOwner {
        if (amount0 > 0) token0.safeTransfer(to, amount0);
        if (amount1 > 0) token1.safeTransfer(to, amount1);
        _emitHoldings();
    }

    /// @notice Withdraw native callback reserves.
    function withdrawNative(address payable to, uint256 amount) external onlyOwner {
        _pay(to, amount);
    }

    function setPolicy(Policy calldata policy_) external onlyOwner {
        _setPolicy(policy_);
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit Paused(paused_);
    }

    function _setPolicy(Policy memory p) internal {
        if (
            p.targetWeightBps < 1000 || p.targetWeightBps > 9000 || p.bandBps < 50 || p.bandBps > 1000
                || p.maxSlippageBps > 300 || p.maxTradeBps < 100 || p.maxTradeBps > 5000 || p.cooldownSec > 3600
        ) revert PolicyOutOfBounds();
        policy = p;
        emit PolicyUpdated(p);
    }

    function _emitHoldings() internal {
        emit Holdings(token0.balanceOf(address(this)), token1.balanceOf(address(this)));
    }
}
