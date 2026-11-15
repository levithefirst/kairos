# Submission

Internal gate: **everything below ✅ by Fri 4 Dec 2026, 9:00 PM WAT.** Deadline: Sat 5 Dec 2026, 9:00 PM WAT (20:00 UTC).
Nothing here is submitted or published by Claude Code.

## Checklist

| | Item | State |
|---|---|---|
| ✅ | Contracts deployed + Sourcify-verified (addresses on both chains in README + DEPLOYMENTS.md) | 7/7 exact_match, 15 Nov |
| ✅ | ≥ 10 full-loop runs recorded with 3 tx hashes each; 3 showcase triplets picked below | 10/10, p50 2,069 ms; re-measure before the gate |
| ✅ | Live site on Vercel works logged-out on a phone; one-click loop < 10 s; fallbacks render | [kairosvault.vercel.app](https://kairosvault.vercel.app): Playwright judge spec 8/8 against production (360 px + desktop, incl. two real guest clicks); phone guest tap median 2,133 ms on screen (5 taps, 1,887–2,244), re-checked after merge `33ec544`, 15 Nov |
| ◐ | Reserves healthy for ≥ 14 days of judging (vault ETH, reactive lREACT, relayer gas) + topup script documented | reactive 9.5 lREACT (≈ 190 loops), vault 0.02 ETH, relayer 0.075 ETH, deployer holds 14.8 lREACT + 0.33 ETH for `npm run topup`; re-check at the gate |
| ◐ | README; JUDGE-GUIDE; SELF-AUDIT; LATENCY; CI green; secret scan clean; git history has no secrets | all written with live data; CI contracts + secrets jobs green; live URL in README, JUDGE-GUIDE, SUBMISSION |
| ⏳ | Demo video script final; video recorded by Fluid, < 3:00, link ready (unlisted until approved) | script final in DEMO-SCRIPT.md; recording after deploy |
| ✅ | DoraHacks BUIDL text drafted below (draft only) | |
| ⏳ | Repo visibility flip and DoraHacks submission: **left for Fluid** | |

## Showcase triplets (for the form)

| | ① Origin (Base) | ② React (Lasna) | ③ Callback (Base) | full ms | on-chain ms |
|---|---|---|---|---:|---:|
| run #8 | [0x5bc7c7cd…3d04](https://sepolia.basescan.org/tx/0x5bc7c7cdbeab34630d7cae032287414b7a0221cf383adb14764b3945dd193d04) | [0xc277c2dd…2c9a](https://lasna.reactscan.net/tx/0xc277c2dd52f03dc119c7464ffefece4d7879c6761d920ae6314e913c30962c9a) | [0xb0208cd3…285e](https://sepolia.basescan.org/tx/0xb0208cd393b9861e324014b5ac75c4050730fc412581b1969c47fa6a9dd6285e) | 1,520 | 1,000 |
| run #1 | [0x523a4cb7…0162](https://sepolia.basescan.org/tx/0x523a4cb717c4f35d6655d11a0dfe49d68663c76a4f3ea8ee3a301dfc9e8f0162) | [0xb9b109c7…5fc4](https://lasna.reactscan.net/tx/0xb9b109c739c400d03fef29591534a504835370e3de0c14c37fb0716913995fc4) | [0x07b3bed3…52c4](https://sepolia.basescan.org/tx/0x07b3bed3644ce842d288b1b7ac09a32dd78cc459394dda338795925dce7a52c4) | 2,069 | 1,600 |
| run #10 | [0xf73749f2…c278](https://sepolia.basescan.org/tx/0xf73749f2352908e90e1e80bc220ac06183f10c3183e08dfec5af555a7b0ac278) | [0x95a9d5d9…f283](https://lasna.reactscan.net/tx/0x95a9d5d9e2afc9e3cdd1bf0c9a9983df428380ceaefbe7d13f98df55e227f283) | [0x0e772fe3…8d17](https://sepolia.basescan.org/tx/0x0e772fe30d5d226b08cb77d764764715eea3db369ad4b7c572675ee49b5b8d17) | 2,084 | 1,600 |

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
> We measure the full loop in milliseconds, per leg, on-chain: p50 2,069 ms / p95 3,606 ms over 10 live runs, 10/10 completed
> (on-chain origin → callback p50 1,600 ms; method and error bars in LATENCY.md). Try it with no wallet: one tap on "Skew the pool" and the three hashes appear live.
>
> Not a stop-loss, not a bridge, not a log-only executor: two-sided, continuous, back to target every time. 38 Foundry tests
> on the real V2 pair, fuzzed sizing, a Playwright judge test, CI, Sourcify-verified contracts.

**Repo:** https://github.com/levithefirst/kairos (public after Fluid's OK)

**Live demo:** https://kairosvault.vercel.app

**Contracts:** KairosVault (Base Sepolia) `0x52af0313387d9b30120376e6a8ffd86ed65ba211`, KairosReactive (Lasna) `0x64a62b3e357A39C4376615Feeb7cb9c66c16CcB6`, KairosSkewer `0xa6796f3a4c70a26d736c2895f56d0c6cfec8401b`, pair `0xAebc90AD9703155161D85011979a3Db9A8d34E02` (all Sourcify exact_match; see DEPLOYMENTS.md)

**Tx hashes:** the three showcase triplets above

**Video:** _unlisted link from Fluid_

---

Final message when every row is ✅: **"Ready. Waiting for your OK to make levithefirst/kairos public and to submit on DoraHacks."**
