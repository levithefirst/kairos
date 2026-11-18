# Self-audit (as a harsh Reactive core-team judge)

> Passes are dated history: numbers inside earlier passes were true on that date. **Current numbers live only in the
> generated block of the README (from [docs/data/numbers.json](data/numbers.json)).**

## Pass 1 · 15 Nov 2026 · before testnet deploy

| Criterion | Score | One-line evidence |
|---|---|---|
| Execution | **1 / 5** | Hard gate not met yet: nothing on testnet (waiting for faucet ETH). Deploy + a full loop rehearsed on Base/Lasna forks with the real system contract and proxy address, so it is one command away. |
| Integration | **4 / 5** | Policy genuinely lives in `react()` with every decision emitted; requestCallbackV_1_0 with injected-sender auth on both sides; reserves + coverDebt; feedback guard tested. Missing: on-chain proof. |
| Usefulness | **3 / 5** | Clear keeper-replacement story and two-sided target-weight behaviour, but a single demo pool with demo tokens. |
| Craft | **4 / 5** | 38 tests on the real v2-core pair incl. fuzz, CI, Playwright judge spec, honest latency method. README numbers still placeholders. |

### Top weaknesses found, and what was done

| # | Weakness (judge's view) | Fix | Before → after |
|---|---|---|---|
| 1 | "The public Base RPC caps `eth_getLogs` at 200 blocks (40 s). Your loop history and band chart will silently be empty." | Logs read from publicnode (5k range, websocket); loops reconstructed from Lasna logs (10k range) + a bounded Base lookup per loop; chunking helper respects any cap. | Would have shipped a blank band chart → history works over ~2.5 h of loops. |
| 2 | "Your hero shows `+0 ms` for react → callback. That's fake precision." | When react and callback surface in the same 300 ms browser poll, the hero reports the combined origin → callback leg and the table leaves the split blank. Added the RPC-independent on-chain figure (Base blocks × 200 ms) next to client timings. | Misleading 0 ms → honest combined leg + on-chain estimate. |
| 3 | "Lasna gas is 100 gwei; your 5 lREACT budget dies after ~90 loops. Judges click for two weeks." | Measured per-loop cost on the fork (147k + 42k + 38k gas → ~0.053 lREACT), raised the funding ask to 0.5 ETH (≈ 450 loops), added `health`/`topup` with caps and a reserve card on the site. | Would have stalled mid-judging → budgeted for 14 days. |

Also fixed during this pass: light-mode contrast of completed hero nodes (citron on white → olive `accent-text`);
breach segments were sub-pixel at real block widths (min 4 px, hatched); the anvil test relayer key revealed that
well-known keys carry EIP-7702 sweepers on Base Sepolia, a reminder that the real relayer must be a fresh key (it is).

### Open (to resolve in Pass 2, after deploy)

- Execution: deploy, Sourcify, 10-run batch, 3 showcase triplets, live URL.
- README "loop in numbers" with real p50/p95.
- Re-score all four criteria against the live system and write the before/after here.

## Pass 2 · 15 Nov 2026 · after testnet deploy

| Criterion | Before | After | One-line evidence |
|---|---|---|---|
| Execution | 1 | **4 / 5** | All 7 contracts live and Sourcify exact_match; 11 live loops, 10/10 recorded runs with three linked hashes each. Not 5 yet: the live site URL (Vercel import) is still outstanding. |
| Integration | 4 | **5 / 5** | Live proof of every claim: precomputed reactive address matched; one `RebalanceRequested` per skew (the vault's own Sync did not trigger a second, `requestCount` = rebalances); `pending` cleared via `Holdings`; debt 0 on both sides; reserves funded both ways. |
| Usefulness | 3 | **3 / 5** | Unchanged and honestly so: a single demo pool with demo tokens. The behaviour is the product (two-sided, continuous, back to target), shown live. |
| Craft | 4 | **4 / 5** | README now carries real numbers and hashes; LATENCY.md has a per-leg profile. Missing: the video and the live URL. |

### Top weaknesses found in this pass, and what was done

| # | Weakness (judge's view) | Fix | Before → after |
|---|---|---|---|
| 1 | "p50 is 2,069 ms against your own 2,000 ms target, and you don't say where the time goes." | Added a computed per-leg profile to LATENCY.md (and `--md-only` to rebuild it): ~60% is origin → react (Reactive Network pickup + Lasna inclusion, 605–2,666 ms); react → callback is a steady 245–607 ms; on-chain origin → callback p50 is 1,600 ms. Target miss stated plainly in README. | Unexplained number → attributed, honest miss. |
| 2 | "On a phone the band chart pushes the page sideways, and on first load the API takes 7 s." | `min-w-0` on grid items + `max-w-full` SVG (360 px test passes with live data); loop reconstruction parallelised: cold `/api/state` 7.2 s → 2.3 s, warm 0.34 s, behind a 1 s edge cache. The hero prefills from static `runs.json` meanwhile. | Broken mobile layout, slow first paint → passes at 360 px, < 2 s hero. |
| 3 | "Your band chart shows a 40-second breach that never happened." | Weight before the first in-window event is unknown; the line now starts at that event instead of back-filling. | False breach → only real breaches drawn. |

Also found and fixed while deploying: Lasna returns a 0 priority fee but rejects a 0 tip, which made viem's deploy
fail before sending anything. The reactive contract was deployed with cast at the precomputed nonce, and every viem
Lasna write now passes explicit fees (SDK-NOTES).

### Still open before the gate (Fri 4 Dec, 9:00 PM WAT)

- Live URL (Vercel import) and the Playwright judge spec against it, including the click test via the real relayer.
- Demo video (Fluid).
- Final 10-run re-measure and reserve top-up.

## Pass 3 · 15 Nov 2026 · against production (kairosvault.vercel.app)

Playwright judge spec: **8/8 against production** (360 px phone + desktop), including two real guest clicks through
the relayer (vault rebalances 11 → 13, one Lasna request each). Guards checked live: cross-origin and origin-less
POSTs refused, GET refused, on-chain cooldown answered with 429 + seconds left, malformed `origin` rejected; `/api/state`
served from the edge cache (90–150 ms hits, 1.4 s miss).

| # | Weakness (judge's view) | Fix | Before → after |
|---|---|---|---|
| 1 | "Your script says ~2 s, but when I tap the button on the site it says 6,152 ms." | Each `/api/run` poll made ~7 sequential RPC calls (> 1 s per poll), so react and callback surfaced late and together. Now the react and callback lookups run in parallel, live polls query up to `latest` without head lookups, the page passes back `originBlock`/`lasnaFrom`, and it polls every 150 ms. The hero also shows the on-chain Base-blocks figure beside the browser timing. | Same chain work, browser-style polling: callback seen at 6,152 ms → **1,604 ms** (median poll 310 ms). Real phone browser on the Vercel preview of this commit, guest tap → swap on screen: **2,169 / 2,289 / 2,372 ms** (3 taps; includes the relayer hop), with legs now arriving separately. Judge spec 8/8 on that preview. |

### Production re-check after merge (main `33ec544`, 15 Nov 2026)

- Production serves the bundle built from this commit (same asset hash). Judge spec **8/8** against
  https://kairosvault.vercel.app at 360 px and desktop, including two real guest clicks.
- A test bug surfaced and was fixed: the click test started its clock *before* `click()`, which can wait while a
  state refresh briefly shows the button as "Ready in N s" (cooldown from the previous test's skew). It reported
  14.8 s for a loop the page had measured at 2.46 s. The clock now starts when the click happens.
- Phone browser (360 px, touch), five guest taps on production, 16 s apart: the page showed **1,887 / 1,997 / 2,133 /
  2,198 / 2,244 ms** (median **2,133 ms**); an independent test clock agreed within 20 ms. On-chain origin → callback
  for the same loops: 5–8 Base blocks (1,000–1,600 ms). The hero prefilled a completed loop in 0.66–1.86 s.
- In 4 of 5 taps the react and callback legs surfaced in the same browser poll (~460 ms cycle), so the hero shows a
  combined ①→③ leg for those; the split per leg is in LATENCY.md (50 ms polling).

## Pass 4 · 18 Nov 2026 · win-audit fixes

| Criterion | Before | After | One-line evidence |
|---|---|---|---|
| Execution | 5 | **5 / 5** | v2 live and Sourcify exact_match; 50/50 recorded live loops with every hash in a CSV; Playwright 10/10 on the v2 preview. |
| Integration | 5 | **5 / 5** | Adds a second subscription that matters: the vault's own `PolicyUpdated` is mirrored by `react()`, so the owner re-targets the Lasna allocator with one Base tx (tested end to end). |
| Usefulness | 3 | **4 / 5** | Anyone can deposit/withdraw (oracle-free shares, never-paused withdrawals); owner-set, bounded, evented target and band shown on the site; measured head-to-head against a keeper bot with an honest table. Still demo tokens on one pool. |
| Craft | 4 | **5 / 5** | One generated set of numbers across README, LATENCY, SUBMISSION, JUDGE-GUIDE, DEMO-SCRIPT and the site; chart; 60-second judge path; history verified clean; guest path stress-tested. |

### Weaknesses found in this pass, and what was done

| # | Weakness (judge's view) | Fix |
|---|---|---|
| 1 | "Your demo script says ~1.5 s, the site says 2.1 s, the README 2,069 ms. Which is it?" | Every number is generated from `docs/data/numbers.json` into marked blocks, each with its method; the site reads the same `runs.json`; the demo script quotes the generated line and tells the narrator to read the number on screen. |
| 2 | "Your per-leg on-chain split is impossible: the Lasna leg is negative." | Measured it: Lasna block timestamps ran 0.6–1.8 s behind Base's in 50/50 runs. Cross-chain timestamp differences are no longer presented as latency; per-leg figures are client-observed on one clock; raw timestamps remain in the CSV with the explanation. |
| 3 | "Is it really better than a keeper?" | Built one (best case: 200 ms polling, same machine and RPC) and measured both on the same 50 market moves. The keeper is faster (784 vs 1,775 ms client p50); the table says so and states what Kairos buys instead (no server, no hot key, on-chain policy) with measured per-rebalance costs. |
| 4 | "The guest status lies when the relayer key is rotated." | Found by the low-balance test: `/api/state` checked the address on record, not the configured key. Fixed; the button now rests with a friendly reason directly under it. |

