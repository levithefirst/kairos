// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {AbstractCallback} from "reactive-lib/base/AbstractCallback.sol";
import {IPayable} from "reactive-lib/interfaces/IPayable.sol";

import {IAggregatorV3} from "./IAggregatorV3.sol";
import {OracleMath} from "./OracleMath.sol";
import {OraclePool} from "./OraclePool.sol";

/// @title KairosVaultV3
/// @notice Kairos v3 on Base Sepolia: the v2 vault (open shares, owner-set target and band, Reactive callback as the
///         only trigger) valued with the Chainlink ETH/USD price instead of a pool's reserves. KairosReactiveV3 on
///         Lasna watches the Chainlink aggregator's AnswerUpdated events and calls `rebalance()` when the price has
///         moved the vault out of its band. The trade executes on OraclePool at the oracle price.
/// @dev Guards at execution, all on the live feed: staleness (`maxPriceAgeSec`), a round-over-round spike guard and a
///      decision-vs-execution drift guard (both `maxDeviationBps`). Policy failures emit RebalanceSkipped, never
///      revert. Same callback auth as v2: the callback proxy AND the injected sender must both match.
contract KairosVaultV3 is ERC20, Ownable, ReentrancyGuard, AbstractCallback {
    using SafeERC20 for IERC20;

    struct Policy {
        uint16 targetWeightBps; // ETH value weight to return to                        bounds 1000..9000
        uint16 bandBps; // tolerated drift either side of target                       bounds 5..1000
        uint16 maxSlippageBps; // max shortfall vs the oracle quote                    bounds 0..300
        uint16 maxTradeBps; // max share of vault value traded per rebalance           bounds 100..5000
        uint32 cooldownSec; // min seconds between executed rebalances                 bounds 0..3600
        uint32 maxPriceAgeSec; // refuse a price older than this                      bounds 60..86400
        uint16 maxDeviationBps; // refuse a round-over-round jump larger than this     bounds 10..5000
    }

    uint256 public constant MINIMUM_SHARES = 1000;
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;

    error PolicyOutOfBounds();
    error ZeroAmount();
    error Slippage();

    event PolicyUpdated(Policy policy);
    event Paused(bool paused);
    event RebalanceSkipped(bytes32 indexed originTx, string reason);
    event Rebalanced(
        bytes32 indexed originTx,
        uint256 originBlock,
        bool soldEth,
        uint256 amountIn,
        uint256 amountOut,
        uint256 weightBeforeBps,
        uint256 weightAfterBps,
        int256 price,
        uint256 timestamp
    );
    /// @notice Audit trail: what the reactive contract saw when it decided (never used for execution).
    event CallbackReceived(bytes32 indexed originTx, uint256 originBlock, int256 answerSeen, uint256 updatedAtSeen);
    /// @notice Vault balances (ETH side, USD side) after any change. Mirrored on Lasna.
    event Holdings(uint256 ethBal, uint256 usdBal);
    event Deposit(address indexed sender, address indexed receiver, uint256 ethIn, uint256 usdIn, uint256 shares);
    event Withdraw(address indexed owner, address indexed receiver, uint256 ethOut, uint256 usdOut, uint256 shares);

    IERC20 public immutable eth;
    IERC20 public immutable usd;
    IAggregatorV3 public immutable feed;
    OraclePool public immutable venue;
    uint256 public immutable scale;

    Policy public policy;
    uint256 public lastRebalanceAt;
    uint256 public rebalanceCount;
    bool public paused;

    constructor(address callbackProxy_, address callbackSender_, address venue_, Policy memory policy_)
        payable
        ERC20("Kairos Vault Share v3", "kVS3")
        Ownable(msg.sender)
        AbstractCallback(IPayable(payable(callbackProxy_)), callbackSender_)
    {
        require(callbackProxy_ != address(0) && callbackSender_ != address(0) && venue_ != address(0), "zero");
        venue = OraclePool(venue_);
        eth = OraclePool(venue_).eth();
        usd = OraclePool(venue_).usd();
        feed = OraclePool(venue_).feed();
        scale = OraclePool(venue_).scale();
        _setPolicy(policy_);
        eth.forceApprove(venue_, type(uint256).max);
        usd.forceApprove(venue_, type(uint256).max);
    }

    // ------------------------------------------------------------------------------------------------
    // Shares (as v2: pro rata to balances, no price read, withdrawals never paused)
    // ------------------------------------------------------------------------------------------------

    function deposit(uint256 maxEth, uint256 maxUsd, uint256 minShares, address receiver)
        external
        nonReentrant
        returns (uint256 shares, uint256 usedEth, uint256 usedUsd)
    {
        require(receiver != address(0), "zero");
        uint256 supply = totalSupply();
        if (supply == 0) {
            if (maxEth == 0 || maxUsd == 0) revert ZeroAmount();
            (usedEth, usedUsd) = (maxEth, maxUsd);
            uint256 minted = Math.sqrt(maxEth * maxUsd);
            if (minted <= MINIMUM_SHARES) revert ZeroAmount();
            _mint(DEAD, MINIMUM_SHARES);
            shares = minted - MINIMUM_SHARES;
        } else {
            (uint256 be, uint256 bu) = balances();
            uint256 se = be == 0 ? type(uint256).max : Math.mulDiv(maxEth, supply, be);
            uint256 su = bu == 0 ? type(uint256).max : Math.mulDiv(maxUsd, supply, bu);
            shares = se < su ? se : su;
            if (shares == 0 || shares == type(uint256).max) revert ZeroAmount();
            usedEth = Math.mulDiv(shares, be, supply, Math.Rounding.Ceil);
            usedUsd = Math.mulDiv(shares, bu, supply, Math.Rounding.Ceil);
        }
        if (shares < minShares) revert Slippage();
        if (usedEth > 0) eth.safeTransferFrom(msg.sender, address(this), usedEth);
        if (usedUsd > 0) usd.safeTransferFrom(msg.sender, address(this), usedUsd);
        _mint(receiver, shares);
        emit Deposit(msg.sender, receiver, usedEth, usedUsd, shares);
        _emitHoldings();
    }

    function withdraw(uint256 shares, uint256 minEth, uint256 minUsd, address receiver)
        external
        nonReentrant
        returns (uint256 outEth, uint256 outUsd)
    {
        if (shares == 0) revert ZeroAmount();
        require(receiver != address(0), "zero");
        uint256 supply = totalSupply();
        (uint256 be, uint256 bu) = balances();
        outEth = Math.mulDiv(shares, be, supply);
        outUsd = Math.mulDiv(shares, bu, supply);
        if (outEth < minEth || outUsd < minUsd) revert Slippage();
        _burn(msg.sender, shares);
        if (outEth > 0) eth.safeTransfer(receiver, outEth);
        if (outUsd > 0) usd.safeTransfer(receiver, outUsd);
        emit Withdraw(msg.sender, receiver, outEth, outUsd, shares);
        _emitHoldings();
    }

    // ------------------------------------------------------------------------------------------------
    // Rebalance (Reactive callback only)
    // ------------------------------------------------------------------------------------------------

    /// @notice Called by the Reactive callback proxy. `reactiveSender` is injected by the network.
    function rebalance(address reactiveSender, bytes32 originTx, uint256 originBlock, int256 answerSeen, uint256 updatedAtSeen)
        external
        onlyServiceProvider
        onlyCallbackSender(reactiveSender)
    {
        emit CallbackReceived(originTx, originBlock, answerSeen, updatedAtSeen);
        _rebalance(originTx, originBlock, answerSeen);
    }

    struct Trade {
        uint256 price;
        uint256 wBefore;
        bool sellEth;
        uint256 amountIn;
        uint256 minOut;
    }

    function _rebalance(bytes32 originTx, uint256 originBlock, int256 answerSeen) internal nonReentrant {
        (Trade memory t, string memory why) = _plan(answerSeen);
        if (bytes(why).length != 0) return _skip(originTx, why);
        _execute(originTx, originBlock, t);
    }

    /// @dev Every guard, in order. Returns a non-empty `why` when the rebalance must be skipped.
    function _plan(int256 answerSeen) internal view returns (Trade memory t, string memory why) {
        if (paused) return (t, "paused");
        Policy memory p = policy;
        if (block.timestamp < lastRebalanceAt + p.cooldownSec) return (t, "cooldown");

        // Always the LIVE feed, with its guards.
        bool ok;
        (ok, t.price, why) = checkedPrice();
        if (!ok) return (t, why);
        if (answerSeen > 0 && OracleMath.deviationBps(t.price, uint256(answerSeen)) > p.maxDeviationBps) {
            return (t, "moved-since-decision");
        }

        (uint256 be, uint256 bu) = balances();
        t.wBefore = OracleMath.ethWeightBps(be, bu, t.price, scale);
        if (OracleMath.inBand(t.wBefore, p.targetWeightBps, p.bandBps)) return (t, "in-band");

        (t.sellEth, t.amountIn) = OracleMath.solve(be, bu, t.price, scale, p.targetWeightBps, venue.feeBps());
        uint256 capUsd = ((OracleMath.ethValue(be, t.price, scale) + bu) * p.maxTradeBps) / OracleMath.BPS;
        uint256 cap = t.sellEth ? (capUsd * scale) / t.price : capUsd;
        if (t.amountIn > cap) t.amountIn = cap;
        if (t.amountIn == 0) return (t, "dust");
        t.minOut =
            (OracleMath.quote(t.sellEth, t.amountIn, t.price, scale) * (OracleMath.BPS - p.maxSlippageBps)) / OracleMath.BPS;
        return (t, "");
    }

    function _execute(bytes32 originTx, uint256 originBlock, Trade memory t) internal {
        try venue.swap(t.sellEth, t.amountIn, t.minOut, address(this)) returns (uint256 out) {
            lastRebalanceAt = block.timestamp;
            rebalanceCount++;
            (uint256 be, uint256 bu) = balances();
            emit Rebalanced(
                originTx,
                originBlock,
                t.sellEth,
                t.amountIn,
                out,
                t.wBefore,
                OracleMath.ethWeightBps(be, bu, t.price, scale),
                int256(t.price),
                block.timestamp
            );
            _emitHoldings();
        } catch {
            _skip(originTx, "venue");
        }
    }

    /// @notice The live price if it passes the guards. `why` names the failed guard: "bad-price", "stale", "spike",
    ///         or "no-prev-round" (the previous round cannot be read, so a spike cannot be ruled out).
    function checkedPrice() public view returns (bool ok, uint256 price, string memory why) {
        (uint80 roundId, int256 answer,, uint256 updatedAt,) = feed.latestRoundData();
        if (answer <= 0) return (false, 0, "bad-price");
        if (block.timestamp > updatedAt + policy.maxPriceAgeSec) return (false, 0, "stale");
        if (roundId == 0) return (false, 0, "no-prev-round");
        try feed.getRoundData(roundId - 1) returns (uint80, int256 prev, uint256, uint256 prevUpdatedAt, uint80) {
            if (prev <= 0 || prevUpdatedAt == 0) return (false, 0, "no-prev-round");
            if (OracleMath.deviationBps(uint256(answer), uint256(prev)) > policy.maxDeviationBps) return (false, 0, "spike");
        } catch {
            return (false, 0, "no-prev-round");
        }
        return (true, uint256(answer), "");
    }

    function _skip(bytes32 originTx, string memory reason) internal {
        emit RebalanceSkipped(originTx, reason);
    }

    // ------------------------------------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------------------------------------

    function balances() public view returns (uint256 ethBal, uint256 usdBal) {
        return (eth.balanceOf(address(this)), usd.balanceOf(address(this)));
    }

    /// @notice ETH value weight at the latest feed answer (no guards: for display).
    function currentWeightBps() external view returns (uint256) {
        (, int256 answer,,,) = feed.latestRoundData();
        if (answer <= 0) return 0;
        (uint256 be, uint256 bu) = balances();
        return OracleMath.ethWeightBps(be, bu, uint256(answer), scale);
    }

    /// @notice Callback reserve health: native balance and outstanding debt at the callback proxy.
    function reserveHealth() external view returns (uint256 ethBalance, uint256 debt) {
        return (address(this).balance, _SERVICE_PROVIDER.debt(address(this)));
    }

    // ------------------------------------------------------------------------------------------------
    // Owner (never custody: the owner cannot move depositors' tokens)
    // ------------------------------------------------------------------------------------------------

    function setPolicy(Policy calldata policy_) external onlyOwner {
        _setPolicy(policy_);
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit Paused(paused_);
    }

    function coverDebt() external {
        _coverDebt();
    }

    function withdrawNative(address payable to, uint256 amount) external onlyOwner {
        _pay(to, amount);
    }

    function _setPolicy(Policy memory p) internal {
        if (
            p.targetWeightBps < 1000 || p.targetWeightBps > 9000 || p.bandBps < 5 || p.bandBps > 1000
                || p.maxSlippageBps > 300 || p.maxTradeBps < 100 || p.maxTradeBps > 5000 || p.cooldownSec > 3600
                || p.maxPriceAgeSec < 60 || p.maxPriceAgeSec > 86400 || p.maxDeviationBps < 10 || p.maxDeviationBps > 5000
        ) revert PolicyOutOfBounds();
        policy = p;
        emit PolicyUpdated(p);
    }

    function _emitHoldings() internal {
        (uint256 be, uint256 bu) = balances();
        emit Holdings(be, bu);
    }
}
