// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

import {IUniswapV2PairLike} from "../interfaces/IUniswapV2.sol";
import {KairosMath} from "../lib/KairosMath.sol";

/// @title RebalancingVault
/// @notice Shared core of a two-token vault that holds a target token0 value weight and rebalances by swapping on a
///         Uniswap V2 pair. Anyone can deposit and withdraw: shares are an ERC-20 minted **pro rata to the vault's
///         current token balances**, so share accounting never reads the pool price and cannot be skewed by
///         manipulating it. Withdrawals are never blocked (not even when paused).
///         What triggers a rebalance is left to the subclass: KairosVault (Reactive Network callback) or
///         KeeperVault (an allowlisted keeper bot, the baseline Kairos is compared against).
/// @dev Testnet demo. Every timer uses block.timestamp, never block counts.
abstract contract MainnetRebalancingVault is ERC20, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Rebalance policy enforced on the execution side. The owner sets it; bounds are hard-coded.
    struct Policy {
        uint16 targetWeightBps; // token0 value weight to return to (5000 = 50%)          bounds 1000..9000
        uint16 bandBps; // tolerated drift either side of target (150 = ±1.5 pp)            bounds 50..1000
        uint16 maxSlippageBps; // max shortfall vs spot-implied output (fee + impact)       bounds 0..300
        uint16 maxTradeBps; // max share of vault value traded per rebalance               bounds 100..5000
        uint32 cooldownSec; // min seconds between executed rebalances                      bounds 0..3600
    }

    /// @notice Shares burned on the first deposit, so the share price can never be inflated from a dust supply.
    uint256 public constant MINIMUM_SHARES = 1000;
    /// @notice Mainnet: a tighter band floor than testnet (50), so natural WETH/USDC moves trigger rebalances.
    uint16 public constant MIN_BAND_BPS = 2;
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;

    error PolicyOutOfBounds();
    error ZeroAddress();
    error ZeroAmount();
    error Slippage();

    /// @notice Emitted on every policy change. KairosReactive subscribes to it and mirrors target and band on Lasna.
    event PolicyUpdated(Policy policy);
    event Paused(bool paused);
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
    /// @notice Vault token balances after any change (deposit, withdraw, rebalance). Mirrored on Lasna.
    event Holdings(uint256 bal0, uint256 bal1);
    event Deposit(address indexed sender, address indexed receiver, uint256 amount0, uint256 amount1, uint256 shares);
    event Withdraw(address indexed owner, address indexed receiver, uint256 amount0, uint256 amount1, uint256 shares);

    IUniswapV2PairLike public immutable pair;
    IERC20 public immutable token0;
    IERC20 public immutable token1;

    Policy public policy;
    uint256 public lastRebalanceAt;
    uint256 public rebalanceCount;
    bool public paused;

    constructor(string memory name_, string memory symbol_, address pair_, Policy memory policy_)
        ERC20(name_, symbol_)
        Ownable(msg.sender)
    {
        if (pair_ == address(0)) revert ZeroAddress();
        pair = IUniswapV2PairLike(pair_);
        token0 = IERC20(IUniswapV2PairLike(pair_).token0());
        token1 = IERC20(IUniswapV2PairLike(pair_).token1());
        _setPolicy(policy_);
    }

    // ------------------------------------------------------------------------------------------------
    // Shares: anyone can deposit and withdraw
    // ------------------------------------------------------------------------------------------------

    /// @notice Deposits up to (`max0`, `max1`) in the vault's current balance ratio and mints shares to `receiver`.
    ///         Only the in-ratio part of each amount is pulled; the rest stays with the caller. The first deposit
    ///         sets the ratio and permanently locks MINIMUM_SHARES.
    /// @return shares Shares minted to `receiver`.
    /// @return used0 token0 pulled. @return used1 token1 pulled.
    function deposit(uint256 max0, uint256 max1, uint256 minShares, address receiver)
        external
        nonReentrant
        returns (uint256 shares, uint256 used0, uint256 used1)
    {
        if (receiver == address(0)) revert ZeroAddress();
        uint256 supply = totalSupply();
        if (supply == 0) {
            if (max0 == 0 || max1 == 0) revert ZeroAmount();
            (used0, used1) = (max0, max1);
            uint256 minted = Math.sqrt(max0 * max1);
            if (minted <= MINIMUM_SHARES) revert ZeroAmount();
            _mint(DEAD, MINIMUM_SHARES);
            shares = minted - MINIMUM_SHARES;
        } else {
            (uint256 b0, uint256 b1) = balances();
            // Shares the caller can afford in the current ratio; the binding token decides.
            uint256 s0 = b0 == 0 ? type(uint256).max : Math.mulDiv(max0, supply, b0);
            uint256 s1 = b1 == 0 ? type(uint256).max : Math.mulDiv(max1, supply, b1);
            shares = s0 < s1 ? s0 : s1;
            if (shares == 0 || shares == type(uint256).max) revert ZeroAmount();
            // Round the amounts pulled up, in the vault's favour.
            used0 = Math.mulDiv(shares, b0, supply, Math.Rounding.Ceil);
            used1 = Math.mulDiv(shares, b1, supply, Math.Rounding.Ceil);
        }
        if (shares < minShares) revert Slippage();
        if (used0 > 0) token0.safeTransferFrom(msg.sender, address(this), used0);
        if (used1 > 0) token1.safeTransferFrom(msg.sender, address(this), used1);
        _mint(receiver, shares);
        emit Deposit(msg.sender, receiver, used0, used1, shares);
        _emitHoldings();
    }

    /// @notice Burns `shares` of the caller and sends the pro-rata token balances to `receiver`. Never paused.
    function withdraw(uint256 shares, uint256 min0, uint256 min1, address receiver)
        external
        nonReentrant
        returns (uint256 out0, uint256 out1)
    {
        if (shares == 0) revert ZeroAmount();
        if (receiver == address(0)) revert ZeroAddress();
        uint256 supply = totalSupply();
        (uint256 b0, uint256 b1) = balances();
        out0 = Math.mulDiv(shares, b0, supply);
        out1 = Math.mulDiv(shares, b1, supply);
        if (out0 < min0 || out1 < min1) revert Slippage();
        _burn(msg.sender, shares);
        if (out0 > 0) token0.safeTransfer(receiver, out0);
        if (out1 > 0) token1.safeTransfer(receiver, out1);
        emit Withdraw(msg.sender, receiver, out0, out1, shares);
        _emitHoldings();
    }

    /// @notice Token amounts a holder of `shares` could withdraw now.
    function previewWithdraw(uint256 shares) external view returns (uint256 out0, uint256 out1) {
        uint256 supply = totalSupply();
        if (supply == 0) return (0, 0);
        (uint256 b0, uint256 b1) = balances();
        return (Math.mulDiv(shares, b0, supply), Math.mulDiv(shares, b1, supply));
    }

    // ------------------------------------------------------------------------------------------------
    // Rebalance core
    // ------------------------------------------------------------------------------------------------

    /// @dev Policy failures never revert: they emit RebalanceSkipped (a revert still costs the trigger gas).
    function _rebalance(bytes32 originTx, uint256 originBlock) internal nonReentrant {
        if (paused) return _skip(originTx, "paused");
        Policy memory p = policy;
        if (block.timestamp < lastRebalanceAt + p.cooldownSec) return _skip(originTx, "cooldown");

        // Always execute against LIVE reserves.
        (uint112 r0, uint112 r1,) = pair.getReserves();
        (uint256 b0, uint256 b1) = balances();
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
        emit Rebalanced(
            originTx, originBlock, sell0, amountIn, amountOut, weightBefore, currentWeightBps(), block.timestamp
        );
        _emitHoldings();
    }

    /// @dev Binary-search the target-landing trade, cap by maxTradeBps of vault value, derive minOut from spot.
    function _size(uint256 b0, uint256 b1, uint256 r0, uint256 r1, Policy memory p)
        internal
        pure
        returns (bool sell0, uint256 amountIn, uint256 amountOut, uint256 minOut)
    {
        (sell0, amountIn) = KairosMath.solveRebalance(b0, b1, r0, r1, p.targetWeightBps);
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

    function balances() public view returns (uint256 b0, uint256 b1) {
        b0 = token0.balanceOf(address(this));
        b1 = token1.balanceOf(address(this));
    }

    /// @notice Vault token0 value weight (bps) at the pair's live spot price.
    function currentWeightBps() public view returns (uint256) {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        (uint256 b0, uint256 b1) = balances();
        return KairosMath.weight0Bps(b0, b1, r0, r1);
    }

    /// @notice What a rebalance would do right now (ignores cooldown/pause). For UIs and tests.
    function previewRebalance()
        external
        view
        returns (bool sell0, uint256 amountIn, uint256 amountOut, uint256 minOut, uint256 weightBps)
    {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        (uint256 b0, uint256 b1) = balances();
        weightBps = KairosMath.weight0Bps(b0, b1, r0, r1);
        (sell0, amountIn, amountOut, minOut) = _size(b0, b1, r0, r1, policy);
    }

    // ------------------------------------------------------------------------------------------------
    // Owner: policy and pause (never custody: the owner cannot move depositors' tokens)
    // ------------------------------------------------------------------------------------------------

    function setPolicy(Policy calldata policy_) external onlyOwner {
        _setPolicy(policy_);
    }

    /// @notice Changes only the target weight and the drift band. Emits PolicyUpdated (mirrored on Lasna).
    function setTargetAndBand(uint16 targetWeightBps_, uint16 bandBps_) external onlyOwner {
        Policy memory p = policy;
        p.targetWeightBps = targetWeightBps_;
        p.bandBps = bandBps_;
        _setPolicy(p);
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit Paused(paused_);
    }

    function _setPolicy(Policy memory p) internal {
        if (
            p.targetWeightBps < 1000 || p.targetWeightBps > 9000 || p.bandBps < MIN_BAND_BPS || p.bandBps > 1000
                || p.maxSlippageBps > 300 || p.maxTradeBps < 100 || p.maxTradeBps > 5000 || p.cooldownSec > 3600
        ) revert PolicyOutOfBounds();
        policy = p;
        emit PolicyUpdated(p);
    }

    function _emitHoldings() internal {
        (uint256 b0, uint256 b1) = balances();
        emit Holdings(b0, b1);
    }
}
