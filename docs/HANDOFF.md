# Kairos: human / browser handoff

Everything here needs a browser or a human. Claude Code does everything else (code, deploys, tests,
measurements, docs). Steps are numbered and copy-pasteable. Do them in order; each says what unblocks.

> Rules for whoever does these steps: testnet only. Use only approved accounts (the bot's own inbox
> `memequant@mail.grokbot.com`, or the `josephmorounfoluwa` Google account). Never use any other personal
> address. Never paste a private key into chat, a doc, a commit, or anywhere except the one place a step
> names.

---

## 1. Funding ✅ done 15 Nov 2026

0.6 ETH received; 0.25 ETH converted to 25 lREACT; contracts deployed (see docs/DEPLOYMENTS.md). Keep this
section for top-ups: if `npm run health` reports LOW and the deployer is short, use the faucets below.

### Original funding steps

**Send Base Sepolia ETH to the deployer:**

```
0xa71Ec4CE4E12b83D28E527e23F30cf13aD663910
```

This is a throwaway testnet key generated for this project. It owns the demo contracts and nothing else.

| Need | Amount | Why |
|---|---|---|
| Minimum to start deploying | **0.2 ETH** | ~0.03 deploy + reserves, 0.02 relayer gas, 0.1 → 10 lREACT |
| Target for 14 days of judging | **0.5 ETH** total | each live loop costs ~0.056 lREACT on Lasna (3 react() runs at 100 gwei); 0.25 ETH → 25 lREACT ≈ 450 loops |

**Fastest route [checked 15 Nov 2026]:** the guest relayer `0x3E758dA840452805B6bD3A6fD1048E7BFeD2E34b` already
holds **0.675 Base Sepolia ETH**, but it only needs ~0.02–0.05. Whoever holds the relayer key (the bot) can send
**0.6 ETH from the relayer to the deployer** above, in any wallet, on Base Sepolia. That covers the full 0.5 ETH target
in one step and leaves ~0.075 ETH of guest gas on the relayer. If you do this, skip the faucets below.

Base Sepolia ETH costs almost nothing per transaction. The real spend is converting ETH to lREACT
(1 ETH → 100 lREACT, via the official faucet contract, which Claude Code calls itself).

**Faucets** (listed on Base's official faucet page https://docs.base.org/base-chain/tools/network-faucets,
each URL checked reachable [verified 15 Nov 2026]). Most allow one claim per 24 h, so claim from several
and repeat on following days until the target is reached:

1. Coinbase Developer Platform faucet (up to 0.1 ETH / 24 h): https://portal.cdp.coinbase.com/onchain-tools/faucet
   Sign in with an approved account → Network: **Base Sepolia** → Token: ETH → paste the deployer address → Claim.
2. thirdweb faucet: https://thirdweb.com/base-sepolia-testnet → "Get funds" / faucet → paste the address.
3. Alchemy faucet (free Alchemy account): https://www.alchemy.com/faucets/base-sepolia
4. QuickNode faucet: https://faucet.quicknode.com/base/sepolia
5. ethfaucet.com: https://ethfaucet.com/networks/base
6. Chainstack faucet (needs a Chainstack API key): https://faucet.chainstack.com/

Check the balance any time: https://sepolia.basescan.org/address/0xa71Ec4CE4E12b83D28E527e23F30cf13aD663910

**When funded, tell Claude Code "funded".** It then runs, in order:
`scripts/wait-funds.sh` → `scripts/faucet-lreact.sh 0.1` (and more later, ≤ 0.5 per call) →
`npm run deploy` → `npm run test:loop -- --runs 1` → `bash scripts/verify.sh` → `npm run test:loop -- --runs 10`.

## 2. Relayer key (guest "Skew the pool" button)

Status: **done by the bot.** Balance after funding the deployer: 0.075 ETH (≈ 2,000+ guest skews). Public address received: `0x3E758dA840452805B6bD3A6fD1048E7BFeD2E34b`.

- The relayer key was generated off-repo by the bot. Claude Code never sees it.
- `npm run deploy` funds the relayer with 0.02 Base Sepolia ETH from the deployer automatically.
- The relayer can only call `KairosSkewer.skew()` (target and selector are hard-coded in `web/api/skew.ts`).
  It holds no tokens and owns nothing. Worst-case abuse burns testnet gas, and the API refuses to send
  below 0.002 ETH.

## 3. Vercel (live site) ✅ done: https://kairosvault.vercel.app

**Ready now:** real addresses are committed (`web/shared/deployments.gen.ts`, `web/src/deployments.json`).

1. https://vercel.com/new → Import Git Repository → `levithefirst/kairos` (private; grant the Vercel GitHub
   app access to that one repo only).
2. **Root Directory: `web`**. Framework preset: Vite (auto-detected). Build command and output: leave defaults
   (`npm run build`, `dist`).
3. Production branch: the branch Claude Code names in chat (currently `ccr-24e13f47-nriqw2`; it may be merged
   to `main` later).
4. Environment Variables (Production + Preview):

   | Name | Value |
   |---|---|
   | `BASE_SEPOLIA_RPC` | `https://sepolia.base.org` |
   | `BASE_SEPOLIA_LOGS_RPC` | `https://base-sepolia-rpc.publicnode.com` |
   | `LASNA_RPC` | `https://lasna-rpc.rnk.dev/` |
   | `RELAYER_PRIVATE_KEY` | the relayer key from step 2. **Paste it here and nowhere else.** Mark it Sensitive. |

5. Deploy. Then open `https://<project>.vercel.app/api/state` and check it returns JSON with `"ok": true`.

## 4. Confirm the live URL ✅ confirmed; Playwright judge spec 8/8 against production (15 Nov)

Send Claude Code the production URL (e.g. `https://kairos-xyz.vercel.app`). It then runs the Playwright judge
test against it (`web/e2e/judge.spec.ts`) and writes the URL into README, JUDGE-GUIDE and SUBMISSION.

## 4b. Merge v2 to `main` (needed now, 18 Nov 2026)

Production (https://kairosvault.vercel.app) is built from `main`, which still points the API at the **retired v1
contracts**. Guest taps there still skew the shared pool (and v2 rebalances), but the production page cannot see v2
loops complete until this branch is merged. Merge `ccr-24e13f47-nriqw2` into `main`; no Vercel env change is needed
(same relayer key). Then tell Claude Code, which re-runs the judge spec and the browser taps against production and
regenerates the numbers.

## 5. Logo

Already in the repo: `web/public/brand/kairos-logo.png` and `kairos-logo-small.jpg`. To replace them, drop
new files at the same paths (an SVG at `web/public/brand/kairos-logo.svg` is also picked up as the
favicon if present). No code change needed.

## 6. Demo video (Fluid)

Script, shot list and captions: `docs/DEMO-SCRIPT.md` (< 3:00, ≤ 380 words of voice-over).

1. Open the live site on the Pixel (or desktop screen capture). Dark mode. Wait until the hero shows three hashes.
2. Record the screen (Pixel: Quick Settings → Screen record → "Record audio: microphone").
3. Follow the shot list. For the Basescan / Reactscan shots, tap the hash links in the hero.
4. Upload as **unlisted** (YouTube or Loom). Do not publish or share it until Fluid approves.
5. Send the unlisted link to Claude Code so it goes into `docs/SUBMISSION.md`.

## 7. Final questions for Fluid (only Fluid answers these)

1. OK to make `levithefirst/kairos` **public**? (GitHub → Settings → General → Danger Zone → Change visibility.)
2. OK to **submit** on DoraHacks with the draft in `docs/SUBMISSION.md`? (Track: Every Second Counts.)

Claude Code does neither.
