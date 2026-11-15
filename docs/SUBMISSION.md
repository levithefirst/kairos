# Submission

Internal gate: **everything below ✅ by Fri 4 Dec 2026, 9:00 PM WAT.** Deadline: Sat 5 Dec 2026, 9:00 PM WAT (20:00 UTC).
Nothing here is submitted or published by Claude Code.

## Checklist

| | Item | State |
|---|---|---|
| ⏳ | Contracts deployed + Sourcify-verified (addresses on both chains in README + DEPLOYMENTS.md) | blocked on testnet ETH (HANDOFF §1); deploy rehearsed on forks |
| ⏳ | ≥ 10 full-loop runs recorded with 3 tx hashes each; 3 showcase triplets picked below | after deploy: `npm run test:loop -- --runs 10` |
| ⏳ | Live site on Vercel works logged-out on a phone; one-click loop < 10 s; fallbacks render | Vercel import (HANDOFF §3); Playwright judge spec passes 8/8 locally |
| ⏳ | Reserves healthy for ≥ 14 days of judging (vault ETH, reactive lREACT, relayer gas) + topup script documented | needs 0.5 ETH total; `npm run health`, `npm run topup` written |
| ◐ | README; JUDGE-GUIDE; SELF-AUDIT; LATENCY; CI green; secret scan clean; git history has no secrets | docs written; history scan clean; LATENCY after deploy |
| ⏳ | Demo video script final; video recorded by Fluid, < 3:00, link ready (unlisted until approved) | script final in DEMO-SCRIPT.md; recording after deploy |
| ✅ | DoraHacks BUIDL text drafted below (draft only) | |
| ⏳ | Repo visibility flip and DoraHacks submission: **left for Fluid** | |

## Showcase triplets (for the form)

_Picked from LATENCY.md after the 10-run batch._

| # | ① Origin (Base) | ② React (Lasna) | ③ Callback (Base) | full ms |
|---|---|---|---|---|
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |

## DoraHacks BUIDL draft

**Name:** Kairos

**Tagline:** A vault that rebalances itself in the second it drifts, with no keeper.

**Track:** Every Second Counts

**Description:**

> Chronos is clock time. Kairos is the right second. Kairos rebalances your vault in the second it drifts, with no keeper.
>
> Kairos is a two-token vault on Base Sepolia that holds a target allocation (50/50 kETH/kUSD, ±1.5 pp) and snaps back
> into band the moment a market move pushes it out. Today that needs a keeper bot or someone watching a chart. In Kairos,
> a Reactive contract on Lasna does the watching and the deciding:
>
> 1. A swap on a real Uniswap V2 pair (canonical v2-core, deployed by us because Base Sepolia has no official V2) emits `Sync`.
> 2. `KairosReactive.react()` on Lasna prices the vault's mirrored holdings at the new reserves and runs the policy in the
>    reactive contract: band, a pending guard against its own feedback, a timestamp cooldown, a dust gate. Every decision is
>    emitted on Lasna as `PolicyDecision`.
> 3. Out of band, it calls `SYSTEM.requestCallbackV_1_0` to the vault. The vault checks both the callback proxy and the
>    injected reactive sender, re-reads live reserves, sizes the trade by binary search, and **swaps on the pair**.
>    Its `Holdings` event flows back to Lasna and closes the loop.
>
> We measure the full loop in milliseconds, per leg, on-chain: p50 __ ms / p95 __ ms over __ runs (method and error bars in
> LATENCY.md). Try it with no wallet: one tap on "Skew the pool" and the three hashes appear live.
>
> Not a stop-loss, not a bridge, not a log-only executor: two-sided, continuous, back to target every time. 38 Foundry tests
> on the real V2 pair, fuzzed sizing, a Playwright judge test, CI, Sourcify-verified contracts.

**Repo:** https://github.com/levithefirst/kairos (public after Fluid's OK)

**Live demo:** _Vercel URL_

**Contracts:** KairosVault (Base Sepolia) `…`, KairosReactive (Lasna) `…`, KairosSkewer `…`, pair `…` (see DEPLOYMENTS.md)

**Tx hashes:** the three showcase triplets above

**Video:** _unlisted link from Fluid_

---

Final message when every row is ✅: **"Ready. Waiting for your OK to make levithefirst/kairos public and to submit on DoraHacks."**
