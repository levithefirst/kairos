// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

/// @title OracleMath
/// @notice Valuation and rebalance sizing at an oracle price. Token "eth" is the volatile side, "usd" the quote;
///         both have 18 decimals, and `price` is USD per ETH scaled by `scale` (10^feedDecimals).
library OracleMath {
    uint256 internal constant BPS = 10_000;

    function ethValue(uint256 eth, uint256 price, uint256 scale) internal pure returns (uint256) {
        return (eth * price) / scale;
    }

    /// @notice ETH value weight of (eth, usd) at `price`, in bps. 0 when the position is empty.
    function ethWeightBps(uint256 eth, uint256 usd, uint256 price, uint256 scale) internal pure returns (uint256) {
        uint256 e = ethValue(eth, price, scale);
        uint256 total = e + usd;
        return total == 0 ? 0 : (e * BPS) / total;
    }

    function inBand(uint256 weightBps, uint256 targetBps, uint256 bandBps) internal pure returns (bool) {
        uint256 d = weightBps > targetBps ? weightBps - targetBps : targetBps - weightBps;
        return d <= bandBps;
    }

    /// @notice Trade that lands exactly on `targetBps` when the venue charges `feeBps` at the oracle price.
    /// @return sellEth True to sell ETH for USD.
    /// @return amountIn ETH in (when selling ETH) or USD in (when buying ETH), before any cap.
    /// @dev Selling X (USD value) of ETH: (E - X)(1 - t) = t(u + X(1 - f))  =>  X = (E(1-t) - t·u) / (1 - t·f).
    ///      Buying with Y USD:            (E + Y(1-f))(1-t) = t(u - Y)       =>  Y = (t·u - E(1-t)) / (1 - f(1-t)).
    function solve(uint256 eth, uint256 usd, uint256 price, uint256 scale, uint256 targetBps, uint256 feeBps)
        internal
        pure
        returns (bool sellEth, uint256 amountIn)
    {
        uint256 e = ethValue(eth, price, scale);
        uint256 a = e * (BPS - targetBps); // E(1-t), scaled by BPS
        uint256 b = usd * targetBps; // t·u, scaled by BPS
        if (a > b) {
            uint256 x = ((a - b) * BPS) / (BPS * BPS - targetBps * feeBps); // USD value of ETH to sell
            return (true, (x * scale) / price);
        }
        if (b > a) {
            return (false, ((b - a) * BPS) / (BPS * BPS - feeBps * (BPS - targetBps)));
        }
        return (false, 0);
    }

    /// @notice Output of a swap at the oracle price with no fee (the reference a slippage bound is measured against).
    function quote(bool sellEth, uint256 amountIn, uint256 price, uint256 scale) internal pure returns (uint256) {
        return sellEth ? (amountIn * price) / scale : (amountIn * scale) / price;
    }

    /// @notice |a - b| / b in bps (b > 0).
    function deviationBps(uint256 a, uint256 b) internal pure returns (uint256) {
        uint256 d = a > b ? a - b : b - a;
        return (d * BPS) / b;
    }
}
