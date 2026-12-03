# Tests

Everything below runs offline in CI (`forge test`, `npm run test:unit`). Counts are from a clean run on main on 3 Dec 2026: **258 passing** (200 Foundry and 58 unit). 8 fork tests are skipped because they need a live RPC.

| Layer | Passing | What it covers |
|---|---|---|
| Foundry, total | **200** (8 fork tests skip without a live RPC) | real Uniswap v2-core pair, MockSystem etched at `0x8888…`, mock callback proxy; also v3, pilot and mainnet tests |
| of which fuzz | 47 (512 runs each locally, 1,024 in CI) | maths, vault, reactive contract, sandwich and replay |
| of which invariant | 8 invariants, 256 runs x 500 calls = 128,000 calls (forge lists them as one test entry) | see below |
| Script + web unit (`node:test`) | **58** | guest gate, formatting and percentiles, log chunking, band replay, published numbers vs raw CSV, pinned v2 addresses |
| **Total** | **258** | 200 Foundry + 58 unit |

Before this change: 51 Foundry + 13 unit.

## Foundry files

| File | Tests | Focus |
|---|---|---|
| `KairosMathFuzz.t.sol` | 24 | `getAmountOut` never drains a reserve and keeps the pair's K check, is monotone and never beats spot; weight bounded, scale-invariant, monotone; `inBand` edges inclusive; `solveRebalance` direction, no overshoot; zero reserves, dust, max-uint overflow |
| `KairosVaultFuzz.t.sol` | 13 | rebalance lands in band (or moves toward target when capped), costs no more than fee + slippage, pair K never shrinks, replay is a no-op; deposits never mint more than pro rata, share value never falls, withdraw never overpays; policy bounds; owner-only; every non-proxy caller and every wrong injected sender reverts |
| `KairosInvariant.t.sol` | 8 invariants + 1 sanity | random deposits, withdrawals, market moves, pauses, authorised and forged callbacks. Only an authorised callback rebalances; uncapped rebalance ends in band; never moves away from target; value conserved apart from fee + slippage; shares conserved; withdraw never overpays; balances back the supply; policy stays in bounds |
| `KairosEdge.t.sol` | 34 | zero reserves, dust, max-uint, paused vault, stale and duplicate callbacks, cooldown, maxTrade cap, extreme push, **reentrancy** through a hostile token (during deposit pull, withdraw payout and the rebalance transfer: deposit, withdraw and rebalance all revert with `ReentrancyGuardReentrantCall`), keeper vault, skewer, native reserves |
| `BreakItLocal.t.sol` | 16 | the three attacks on `/break-it/` run offline: sandwich (both directions, 1% to 80% of the reserve, fuzzed): attacker always loses, vault never does; replay (same callback, late by an hour, any origin hash gives the same result); forged callbacks (attacker, wrong injected sender, owner, the reactive contract itself, `react()` from anyone); donation attack on a fresh vault |
| `KairosReactiveFuzz.t.sol` | 16 | decision code vs weight, paused always wins, one request per pending, timeout reopens, other chains and emitters ignored, only the system contract can call `react()`, callback payload carries origin and seen reserves, policy mirror bounds, gates and gas-limit bounds, owner-only, pending lifecycle |
| existing | 51 | loop, skewer, v2 deposit/withdraw, reactive policy table, fork break-it (6, opt-in) |

## Script and web unit tests (`scripts/*.test.ts`)

`gate.test.ts` (13, guest gate), `format.test.ts` (14), `shared.test.ts` (15), `data.test.ts` (16). Highlights: the published p50 / p95 (1,775 / 2,368 ms) are recomputed from the raw CSV with nearest-rank; the v2 vault and reactive addresses are pinned; `DECISION_LABEL` is checked against the `CODE_*` constants in `KairosReactive.sol`; every break-it row has real tx hashes.

## Findings

No contract bug was found. One behaviour worth knowing: on a freshly deployed vault a very large donation makes a *small* later deposit revert with `ZeroAmount` (the 1,000 burned shares stop the classic inflation theft, so the cost is a revert, never a loss). Covered by `test_forged_inflationAttackOnFirstDepositIsBlocked`.
