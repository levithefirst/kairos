<p align="center"><img src="web/public/brand/kairos-logo.png" alt="kairos" width="120" /></p>

# kairos

> **Chronos is clock time. Kairos is the right second. Kairos rebalances your vault in the second it drifts, with no keeper.**

Kairos is a two-token vault on Base Sepolia that holds a target allocation and snaps itself back into band the
instant a market move pushes it out. A Reactive contract on Lasna watches the pool, holds the rebalance policy
in `react()`, and calls back to the vault, which **actually swaps on a real Uniswap V2 pair**. No keeper bot, no
cron, no human. The full loop is measured in milliseconds, per leg.

**Live demo:** _Vercel URL pending import (docs/HANDOFF.md §3)_ · contracts are live on testnet now · **20 s GIF:** _placeholder, recorded with the demo video_ ·
Reactive Omni Buildathon, track **Every Second Counts**.

---

## The loop in numbers

10/10 live runs on Base Sepolia + Lasna, 15 Nov 2026 ([`docs/LATENCY.md`](docs/LATENCY.md), method and error bars included).

| | p50 | p95 | min |
|---|---:|---:|---:|
| **Full loop**: skew sent → vault swap seen (client-observed, 50 ms polling) | **2,069 ms** | 3,606 ms | 1,520 ms |
| Origin receipt seen → vault swap seen | 1,677 ms | 3,087 ms | 1,031 ms |
| On-chain: Base blocks from origin to callback × 200 ms | 1,600 ms | 3,000 ms | 1,000 ms |
| Leg: react (Lasna) seen → callback (Base) seen | 421 ms | 607 ms | 245 ms |

The target was p50 ≤ 2,000 ms; we measured 2,069 ms. About 60% of it is the origin → react leg (the Reactive
Network picking up the Base block and Lasna including `react()`), which Kairos does not control; the profile is in LATENCY.md.

Example triplets (① origin on Base → ② react on Lasna → ③ callback swap on Base):

| | ① Origin | ② React | ③ Callback | full ms | on-chain ms |
|---|---|---|---|---:|---:|
| run #8 | [0x5bc7c7cd…3d04](https://sepolia.basescan.org/tx/0x5bc7c7cdbeab34630d7cae032287414b7a0221cf383adb14764b3945dd193d04) | [0xc277c2dd…2c9a](https://lasna.reactscan.net/tx/0xc277c2dd52f03dc119c7464ffefece4d7879c6761d920ae6314e913c30962c9a) | [0xb0208cd3…285e](https://sepolia.basescan.org/tx/0xb0208cd393b9861e324014b5ac75c4050730fc412581b1969c47fa6a9dd6285e) | 1,520 | 1,000 |
| run #1 | [0x523a4cb7…0162](https://sepolia.basescan.org/tx/0x523a4cb717c4f35d6655d11a0dfe49d68663c76a4f3ea8ee3a301dfc9e8f0162) | [0xb9b109c7…5fc4](https://lasna.reactscan.net/tx/0xb9b109c739c400d03fef29591534a504835370e3de0c14c37fb0716913995fc4) | [0x07b3bed3…52c4](https://sepolia.basescan.org/tx/0x07b3bed3644ce842d288b1b7ac09a32dd78cc459394dda338795925dce7a52c4) | 2,069 | 1,600 |
| run #10 | [0xf73749f2…c278](https://sepolia.basescan.org/tx/0xf73749f2352908e90e1e80bc220ac06183f10c3183e08dfec5af555a7b0ac278) | [0x95a9d5d9…f283](https://lasna.reactscan.net/tx/0x95a9d5d9e2afc9e3cdd1bf0c9a9983df428380ceaefbe7d13f98df55e227f283) | [0x0e772fe3…8d17](https://sepolia.basescan.org/tx/0x0e772fe30d5d226b08cb77d764764715eea3db369ad4b7c572675ee49b5b8d17) | 2,084 | 1,600 |

## The problem

Keeping a portfolio at a target weight today needs a keeper bot or a human watching a chart. Keepers are a cost and
a liveness risk: someone has to run them, fund them and notice when they stop. (Crypto AutoPay, a 2024 Reactive
winner, made the same point about Gelato and Chainlink keepers.) Kairos turns rebalancing from a job someone runs
into a reaction the chain performs.

## How it works

```
 Base Sepolia                          Reactive Lasna                         Base Sepolia
┌───────────────────┐  Sync(r0,r1)   ┌─────────────────────────────┐        ┌──────────────────────────┐
│ Uniswap V2 pair   │ ─────────────▶ │ KairosReactive.react()      │        │ KairosVault.rebalance()  │
│ kETH / kUSD       │                │  mirror holdings × price    │        │  onlyServiceProvider     │
│ (canonical v2-core│                │  band? pending? cooldown?   │ request│  onlyCallbackSender      │
│  unmodified)      │                │  dust? → PolicyDecision     │ ──────▶│  live reserves → size    │
└───────────────────┘                │  → requestCallbackV_1_0 ────┼─proxy─▶│  → pair.swap()           │
        ▲                            └─────────────────────────────┘        └────────────┬─────────────┘
        │                                         ▲   Holdings / RebalanceSkipped         │
        └────────────── swap ─────────────────────┼───────────────────────────────────────┘
                                                  └── clears `pending`, updates the mirror
```

1. **Market moves.** Any swap on the pair emits `Sync`. For the demo, `KairosSkewer.skew()` is a permissionless swap
   that swings the price 8% past its anchor, alternating direction forever.
2. **Lasna reacts.** `KairosReactive` subscribed (in its constructor) to the pair's `Sync` and the vault's `Holdings`
   and `RebalanceSkipped`. `react()` prices the mirrored holdings at the new reserves and runs the policy. Every
   decision is emitted as `PolicyDecision(originTx, code, weightBps)` on Lasna.
3. **It calls back.** Out of band, with every gate passed, `react()` calls `SYSTEM.requestCallbackV_1_0` to the vault
   with the origin tx hash in the payload and `address(0)` as the first argument (the network injects the reactive
   contract's address there).
4. **The vault swaps.** `rebalance()` checks the callback proxy *and* the injected sender, re-reads live reserves,
   binary-searches the trade that lands on target (after its own price impact), caps it, checks slippage, and swaps
   on the pair. Its `Holdings` log flows back to Lasna and clears the pending flag.

Deeper: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## What Kairos is not

- **Not a stop-loss / take-profit.** No one-shot exit to a stable coin, no user price trigger. It is two-sided and
  continuous, and returns to a **target weight** every time.
- **Not a bridge or mirror swap.** Origin and destination are both Base Sepolia. Lasna is only the brain.
- **Not a log-only executor.** Every executed callback moves tokens through the pair (asserted in tests).
- Not a withdrawal queue, autopay, drain guard or alert.

## Sponsor-integration checklist

| | Item | Where |
|---|---|---|
| ✅ | `SYSTEM.subscribe` to the pair's `Sync` + the vault's `Holdings` / `RebalanceSkipped` | [KairosReactive.sol:93](contracts/src/KairosReactive.sol#L93) |
| ✅ | `react()` is `onlySystem` and holds the policy: band, pending guard, cooldown, dust gate, decision events | [KairosReactive.sol:100](contracts/src/KairosReactive.sol#L100), [:131](contracts/src/KairosReactive.sol#L131) |
| ✅ | `SYSTEM.requestCallbackV_1_0` with `CallbackConfiguration_V_1_0` (84532, vault, gasLimit, payload with `address(0)` first) | [KairosReactive.sol:163](contracts/src/KairosReactive.sol#L163), [:157](contracts/src/KairosReactive.sol#L157) |
| ✅ | Vault authenticates the proxy (`onlyServiceProvider`) **and** the injected sender (`onlyCallbackSender`, immutable, precomputed from the Lasna nonce) | [KairosVault.sol:93](contracts/src/KairosVault.sol#L93), [deploy.ts](scripts/deploy.ts) |
| ✅ | Callback **actually swaps** on a real Uniswap V2 pair (balances + reserves change; tested) | [KairosVault.sol:126](contracts/src/KairosVault.sol#L126), [test](contracts/test/KairosVault.t.sol#L68) |
| ✅ | Reserves funded on both sides; public `coverDebt()` on both; health in the UI; `scripts/health.ts` | [KairosVault.sol:196](contracts/src/KairosVault.sol#L196), [KairosReactive.sol:179](contracts/src/KairosReactive.sol#L179) |
| ✅ | Timestamps, never block counts, for every timer (vault cooldown, reactive cooldown + pending timeout, skewer cooldown); a test fails if `block.number` appears in `src/` | [NoBlockNumber.t.sol](contracts/test/NoBlockNumber.t.sol) |
| ✅ | Solidity 0.8.29, `reactive-lib-omni` pinned at `3ade0dc`, no ReactVM / `vmOnly` / `Callback` event / Kopli | [foundry.toml](contracts/foundry.toml), [.gitmodules](.gitmodules) |
| ✅ | Sourcify-verified on 84532 and 5318007 (all 7 contracts, exact_match) | [DEPLOYMENTS.md](docs/DEPLOYMENTS.md) |
| ✅ | Full-loop latency, per leg, ≥ 10 runs, p50/p95, method stated (p50 2,069 ms, 10/10 passed) | [LATENCY.md](docs/LATENCY.md) |
| ✅ | Lasna only, testnet only | |

## Judging criteria → evidence

| Criterion | Evidence |
|---|---|
| **Execution** | One-click live loop on the site with three linked hashes; ≥ 10 recorded runs in [LATENCY.md](docs/LATENCY.md); Sourcify links in [DEPLOYMENTS.md](docs/DEPLOYMENTS.md) |
| **Integration** | The reactive contract *is* the allocator ([react()](contracts/src/KairosReactive.sol#L100)); proxy + sender auth; reserves + `coverDebt()`; timestamp timers; feedback-loop guard [tested](contracts/test/KairosLoop.t.sol#L54) |
| **Usefulness** | Removes the keeper or human from rebalancing; two-sided, continuous, target-weight. Fits LP vaults, DAO treasuries, index baskets |
| **Craft** | 38 Foundry tests on the real v2-core pair (incl. fuzz), CI, Playwright judge test, honest latency method, [SELF-AUDIT.md](docs/SELF-AUDIT.md), [JUDGE-GUIDE.md](docs/JUDGE-GUIDE.md) |

## Deployed addresses

| Contract | Chain | Address | Sourcify |
|---|---|---|---|
| KairosVault | Base Sepolia | [`0x52af0313387d9b30120376e6a8ffd86ed65ba211`](https://sepolia.basescan.org/address/0x52af0313387d9b30120376e6a8ffd86ed65ba211) | [exact_match](https://repo.sourcify.dev/84532/0x52af0313387d9b30120376e6a8ffd86ed65ba211) |
| KairosReactive | Lasna | [`0x64a62b3e357A39C4376615Feeb7cb9c66c16CcB6`](https://lasna.reactscan.net/address/0x64a62b3e357A39C4376615Feeb7cb9c66c16CcB6) | [exact_match](https://repo.sourcify.dev/5318007/0x64a62b3e357A39C4376615Feeb7cb9c66c16CcB6) |
| KairosSkewer (permissionless `skew()`) | Base Sepolia | [`0xa6796f3a4c70a26d736c2895f56d0c6cfec8401b`](https://sepolia.basescan.org/address/0xa6796f3a4c70a26d736c2895f56d0c6cfec8401b#writeContract) | [exact_match](https://repo.sourcify.dev/84532/0xa6796f3a4c70a26d736c2895f56d0c6cfec8401b) |
| Uniswap V2 pair kETH/kUSD | Base Sepolia | [`0xAebc90AD9703155161D85011979a3Db9A8d34E02`](https://sepolia.basescan.org/address/0xAebc90AD9703155161D85011979a3Db9A8d34E02) | [exact_match](https://repo.sourcify.dev/84532/0xAebc90AD9703155161D85011979a3Db9A8d34E02) |

Factory, tokens, deploy blocks, wiring checks and actual spend: [`docs/DEPLOYMENTS.md`](docs/DEPLOYMENTS.md).

## Reproduce it

Requirements: Foundry (1.5+), Node 22+.

```bash
git clone --recurse-submodules https://github.com/levithefirst/kairos && cd kairos
cd contracts && forge build && forge test && cd ..   # 38 tests, no network needed
npm ci && (cd web && npm ci)
cp .env.example .env                                # put a THROWAWAY testnet key in DEPLOYER_PRIVATE_KEY
```

Testnet run (Base Sepolia + Lasna):

```bash
# 1. fund the deployer with ≥ 0.2 Base Sepolia ETH (faucets: docs/HANDOFF.md §1)
bash scripts/wait-funds.sh
bash scripts/faucet-lreact.sh 0.1                   # 0.1 ETH → 10 lREACT on Lasna (refuses > 0.5)
npm run deploy                                      # idempotent; precomputes the reactive address
npm run test:loop -- --runs 1                       # quick live check (< 10 s or it fails)
bash scripts/verify.sh                              # Sourcify, no API key
npm run test:loop -- --runs 10                      # writes docs/LATENCY.md + web/public/runs.json
npm run health                                      # reserves, debt, last loop age; covers debt if any
```

Without testnet funds you can run the whole loop locally against forks, with the real system contract code on Lasna:

```bash
anvil --fork-url https://base-sepolia-rpc.publicnode.com --port 8545 --block-time 1 &
anvil --fork-url https://lasna-rpc.rnk.dev/ --port 8546 --block-time 1 &
# fund the deployer on both forks with anvil_setBalance, then:
export KAIROS_STATE=deployments/local-state.json BASE_SEPOLIA_RPC=http://127.0.0.1:8545 \
  BASE_SEPOLIA_LOGS_RPC=http://127.0.0.1:8545 LASNA_RPC=http://127.0.0.1:8546
npx tsx scripts/deploy.ts && npx tsx scripts/sim-network.ts &   # simulator stands in for the network
npm run test:loop -- --runs 2
```

Site: `cd web && npm run dev` (with `npx tsx scripts/dev-api.ts` serving `/api`). Deployed on Vercel with root `web/`.

## Security notes

- **Testnet only.** Base Sepolia + Reactive Lasna. Demo tokens (kETH, kUSD) are mintable by the deployer and the skewer
  and have no value.
- **Single-owner demo vault.** Deposits and withdrawals are owner-only; the owner can pause and set policy within hard
  bounds (band 50–1000 bps, slippage ≤ 300 bps, trade ≤ 50%, cooldown ≤ 3600 s).
- **Callback auth is two checks**, both required: `msg.sender` is the Base Sepolia callback proxy, and the injected first
  argument is our `KairosReactive` (immutable `_CALLBACK_SENDER`, precomputed from the deployer's Lasna nonce and asserted
  after deploy).
- **Execution never trusts the reactive contract's view of the pool**: the vault re-reads live reserves, sizes the trade
  itself, caps it and enforces `minOut`. Policy failures emit `RebalanceSkipped` instead of reverting.
- **Guest relayer scope.** A separate throwaway key, held only in Vercel env, with ~0.02 testnet ETH and no tokens. The
  serverless function can only send the fixed `skew()` calldata to the fixed skewer address. Guards: same-origin check,
  1 skew per 15 s per IP, on-chain cooldown read first (zero gas wasted), and a 0.002 ETH floor. Worst case: testnet gas.
- **No secrets in git.** `.env` and `.secrets/` are ignored from the first commit; a pre-commit hook and CI scan tracked
  files and the full history; CI also runs gitleaks.

## Limitations (honest)

- Demo tokens and a single demo pool. A production version would watch a real pool and use an oracle or TWAP
  sanity check alongside spot.
- The vault mirrors holdings on Lasna from `Holdings` events, so a direct token transfer to the vault (which emits nothing)
  is only seen at the next deposit, withdraw or rebalance. The vault re-reads live balances before trading, so this
  can only delay a rebalance, never mis-size one.
- Latency numbers are observed through public RPCs, which add their own lag; see the method in LATENCY.md.
- `getLogs` on the public Base RPC is capped at 200 blocks, so loop history is reconstructed from Lasna logs (10k-block
  window) plus a bounded Base lookup per loop.

## Built during the event

Every commit in this repository was made during the Reactive Omni Buildathon (after 5 Nov 2026). Licence: [MIT](LICENSE).
