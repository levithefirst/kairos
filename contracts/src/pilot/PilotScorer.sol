// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

/// @title PilotScorer
/// @notice A tiny on-chain neural network (2 inputs -> 3 ReLU hidden units -> 1 output), fixed point 1e4.
///         Inputs: realized volatility (bps, EWMA of |round-over-round move|) and drift (bps, EWMA of signed move).
///         Output: the recommended rebalance band in bps. The registry caps the LLM's proposed band to within
///         +/- `tolBps` of this output, so the on-chain model bounds every AI decision.
/// @dev Weights are constants so anyone can recompute the output off-chain (agent/scorer.mjs mirrors this exactly).
library PilotScorer {
    int256 internal constant ONE = 1e4;

    // Hidden layer weights (x1e4). h_j = relu(w1j*vol + w2j*|drift| + bj), inputs in bps.
    int256 internal constant W11 = 20000; // 2.0 * vol
    int256 internal constant W21 = 5000; //  0.5 * |drift|
    int256 internal constant B1 = 0;
    int256 internal constant W12 = 10000; // 1.0 * vol
    int256 internal constant W22 = -10000; // -1.0 * |drift|  (fires when moves are noise, not trend)
    int256 internal constant B2 = 0;
    int256 internal constant W13 = -10000; // calm-market unit
    int256 internal constant W23 = 0;
    int256 internal constant B3 = 20 * ONE;
    // Output: band = 25 + 1.0*h1 + 0.5*h2 + 1.0*h3 (bps)
    int256 internal constant V1 = 10000;
    int256 internal constant V2 = 5000;
    int256 internal constant V3 = 10000;
    int256 internal constant C = 25 * ONE;

    function _relu(int256 x) private pure returns (int256) {
        return x > 0 ? x : int256(0);
    }

    /// @return bandBps recommended band, clamped to [minBand, maxBand]
    function score(uint256 volBps, int256 driftBps, uint16 minBand, uint16 maxBand) internal pure returns (uint16) {
        int256 v = int256(volBps > 5000 ? 5000 : volBps);
        int256 d = driftBps < 0 ? -driftBps : driftBps;
        if (d > 5000) d = 5000;
        int256 h1 = _relu(W11 * v + W21 * d + B1);
        int256 h2 = _relu(W12 * v + W22 * d + B2);
        int256 h3 = _relu(W13 * v + W23 * d + B3);
        int256 out = (V1 * h1 + V2 * h2 + V3 * h3) / ONE + C; // still x1e4
        out = out / ONE;
        if (out < int256(uint256(minBand))) return minBand;
        if (out > int256(uint256(maxBand))) return maxBand;
        return uint16(uint256(out));
    }
}
