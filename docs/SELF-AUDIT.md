# Self-audit (as a harsh Reactive core-team judge)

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
