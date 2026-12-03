# Value and drift: what Kairos does, measured

Live page: `/value/` on the site (source `web/src/value/`). Everything below is replayed from on-chain events of the live v2 vault on Base Sepolia, **pinned at block 66,803,448 (3 Dec 2026, 07:22:38 UTC / 08:22 WAT)**. More loops will have been sent since; the numbers here and on the page do not move.

Reproduce: `npx tsx scripts/value-fetch.ts && npx tsx scripts/value-analyze.ts` (read-only, public RPC, no keys). Raw events: `docs/data/value-raw.json`. Figures: `web/src/value/value.gen.json`.

## 1. Drift (out of band over time)

| | Kairos vault | Unmanaged (the same deposit, never traded) |
|---|---:|---:|
| Share of the 50-loop batch window (18 Nov, 10 min) spent out of the ±150 bps band | **11.4%** (69 s of 604 s) | **50.4%** (304 s) |
| Median time from a market push back inside the band | **1.4 s** (p95 2.4 s, max 3.0 s) | until the price itself moves back |
| Rebalances that ended inside the band | 94 of 94 | n/a |

- Out of band = distance beyond ±150 bps of the 5,000 bps (50%) target, weight = kUSD value ÷ (kUSD + kETH × pool price), recomputed at every pair `Sync` and vault `Holdings` log, in block and log order. Time is block delta × 200 ms (same method as `LATENCY.md`).
- A push puts either vault about 238 bps out of band (median; max 245). Only Kairos comes back.
- **Baseline fairness.** The unmanaged line uses the pool prices that actually happened, including the vault's own swaps. Those moved the pool price by at most 19 bps (the pool holds ~3.1 M kUSD; the vault 60–80 k), so the counterfactual is the same to within that.
- **The unmanaged share depends on how often we press the skew button** (every ~12 s in the batch). Read the per-event figure, not the 50%.
- **Not covered by these numbers:** 97 pushes were sent; 94 ended in a rebalance, 1 in an `RebalanceSkipped("in-band")` (the callback of 19 Nov that arrived 70 min late, see `SDK-NOTES.md`; Kairos did not correct that push, and the vault was back in band by the time the callback landed), and 2 have no vault response in the snapshot: `0x6975181d…27546e5` (19 Nov 19:39 UTC, inside the same delivery stall) and `0xcdac6070…e91481` (sent 7 blocks before the snapshot, most likely still in flight).

## 2. Value vs hold, after fees and gas

Hold = the single deposit of 18 Nov 08:41 UTC (27,653.63 kUSD + 10 kETH), never traded. No other deposit or withdrawal happened. At the snapshot the vault holds 36,345.33 kUSD + 13.117 kETH after 94 rebalances (confirmed against live `balanceOf` at the block; the replay matches to 1 part in a million). kUSD is counted at $1.

| Priced at | kETH price | Hold | Vault, after gas | vs hold |
|---|---:|---:|---:|---:|
| Kairos pool (demo) | $3,233.51 | $59,989 | $78,760 | **+31.29%** (+$18,771) |
| Chainlink ETH/USD (Base Sepolia) | $1,575.89 | $43,413 | $57,017 | **+31.34%** (+$13,604) |

- The pool prices kETH at **2.05×** the Chainlink price. The pool's price is a demo anchor ($3,000) moved ±8% by our skewer; the Chainlink feed (aggregator `0xa24A68DD788e1D7eb4CA517765CFb2b7e217e7a3`, answer at the snapshot block) is the real market. Both columns agree on the sign because the vault gained **tokens** (+8,692 kUSD and +3.12 kETH), not price.
- **Why this is not alpha.** Every push is our own skewer moving the pool between $2,761 and $3,239 around a fixed anchor. The vault buys kETH after pushes down and sells after pushes up, harvesting a swing that is mean-reverting by construction. The other side of those trades is demo tokens the faucet mints for free. Treat +31% as a test of the plumbing, not of the strategy.
- **Costs.** Swap fees (0.3% of each swap's input): $721 in total, already inside the balances. Base gas: 0.000181 ETH for 94 loops ($0.29 at Chainlink, $0.59 at the pool price); 50 loops are measured (`bench-runs.csv`, `kairos_base_charge_wei`), 44 are estimated at their median of 1.94 millionths of an ETH. Reactive (Lasna) gas: 4.03 lREACT at the measured 0.0429 per loop. lREACT is a free testnet token; at REACT's CoinGecko price on 3 Dec ($0.001735) that would be about $0.007 if mainnet charged the same, which is **not** verified.

### Modelled on the real market (not on-chain)

The same policy (50/50, ±150 bps, 25% max trade, 0.3% fee, measured gas) re-run on the 5,213 real Chainlink ETH/USD updates from 18 Nov to 3 Dec, assuming a deep pool that tracks Chainlink, no price impact and no delivery latency. ETH went $1,811 → $1,576 (−13.0%).

| | Policy | Unmanaged 50/50 |
|---|---:|---:|
| Rebalances | 8 | n/a |
| Final value of $100 (after fees $0.037 and gas $0.024 per $100) | $93.60 | $93.50 |
| vs hold | **+0.10%** (+0.16% before fees and gas) | |
| Share of updates out of band | 0.2% | 68% |
| Max distance beyond the band | 19 bps | 256 bps |

On a real path the edge over holding is a rounding error: the −13% market move dominates both. What the vault changes is the drift. With a ±500 bps band the policy would have made no trades at all.

## 3. Who uses this

A treasury steward at a small DAO or grants program holding roughly half its runway in ETH and half in a stable. The board voted a target (50/50) and a tolerance (±1.5 pp) and wants it held between meetings. Today that means rebalancing by hand, or paying for a keeper bot: a server, a funded hot key and an uptime pager somebody has to own.

Kairos puts the rule on-chain: a Reactive contract watches the pool and decides; the vault accepts the callback only from that contract through Reactive's proxy; each rebalance is capped (1% slippage, 25% of value, 3 s cooldown in this demo); policy limits are hard-coded bounds; withdrawals are never blocked, even when paused.

**This is a profile, not a customer.** Nobody uses Kairos in production. It is a testnet demo with demo tokens.

**Not ready for real funds:** it values itself at the pool's own price, not an oracle, so a well-funded attacker could still move the number it trades on (the slippage cap bounds the loss per rebalance, it does not remove the problem); Reactive delivery can stall (70 min on 19 Nov); a keeper bot is faster in our own test (the case for Kairos is who has to run it, not speed); unaudited (self-audit only).

## Caveats, in one place

1. One pinned block; later loops are not included.
2. Pool-priced numbers use a made-up price; Chainlink-priced numbers use the real one but kUSD and kETH are still demo tokens with no market.
3. The +31% comes from our own skewer. The modelled +0.10% is the figure to quote for a real market, and it is a model.
4. Hold-only baseline uses actual pool prices (vault impact ≤ 19 bps).
5. 44 of 94 gas figures are estimates at the measured median.
6. The drift window is the one recorded 50-loop batch; the unmanaged out-of-band share there depends on our press cadence.
7. REACT price and the mainnet-cost remark are external and unverified.
