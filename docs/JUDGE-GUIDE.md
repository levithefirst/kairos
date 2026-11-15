# Judge guide

Kairos in 10 seconds: open the site, the hero already shows the last real loop (three hashes, ms). Click **Skew the
pool**: a real swap pushes the vault out of band, `KairosReactive.react()` on Lasna decides, and the vault swaps back
on Base Sepolia, live on screen. No wallet. Prefer your own wallet? Call `skew()` on the skewer's Basescan
*Write Contract* tab; it is permissionless (10 s cooldown).

Live site: _pending Vercel import_. The same mapping is in the site's **Judge guide** drawer, with live links.

## Execution (hard gate)

| Evidence | Link |
|---|---|
| A completed loop, three linked hashes | site hero, plus 3 showcase triplets in [SUBMISSION.md](SUBMISSION.md) _(after deploy)_ |
| ≥ 10 recorded runs, p50/p95, method | [LATENCY.md](LATENCY.md) _(after deploy)_ |
| Origin tx: pair `Sync` from a real swap | Basescan link in each run row |
| React tx on Lasna: `PolicyDecision` + `RebalanceRequested` + the system's callback-request event | Reactscan link in each run row |
| Callback tx on Base: `CallbackReceived`, token `Transfer`s, pair `Sync` + `Swap`, vault `Rebalanced` + `Holdings` | Basescan link in each run row |
| Contracts Sourcify-verified on 84532 and 5318007 | [DEPLOYMENTS.md](DEPLOYMENTS.md) _(after deploy)_ |

## Integration

| Claim | Code |
|---|---|
| Subscriptions in the constructor: pair `Sync`, vault `Holdings`, vault `RebalanceSkipped` | [KairosReactive.sol:93](../contracts/src/KairosReactive.sol#L93) |
| `react()` is `onlySystem`, routes by contract + topic, never reverts on unknown logs | [KairosReactive.sol:100](../contracts/src/KairosReactive.sol#L100) |
| The policy lives on Lasna: paused → band → pending (20 s timeout) → cooldown (Lasna timestamp) → dust → request | [KairosReactive.sol:131](../contracts/src/KairosReactive.sol#L131) |
| Every decision is an event: `PolicyDecision(originTx, code, weightBps)` | same |
| `requestCallbackV_1_0` with `address(0)` as the first payload argument | [KairosReactive.sol:157](../contracts/src/KairosReactive.sol#L157), [:163](../contracts/src/KairosReactive.sol#L163) |
| Vault auth: proxy **and** injected sender (immutable, precomputed from the Lasna nonce, asserted after deploy) | [KairosVault.sol:93](../contracts/src/KairosVault.sol#L93), [deploy.ts](../scripts/deploy.ts) |
| Execution re-reads live reserves, sizes, caps, enforces `minOut` | [KairosVault.sol:102](../contracts/src/KairosVault.sol#L102), [KairosMath.sol:79](../contracts/src/lib/KairosMath.sol#L79) |
| The callback moves funds through the pair | [KairosVault.sol:126](../contracts/src/KairosVault.sol#L126), [test](../contracts/test/KairosVault.t.sol#L68) |
| Feedback-loop guard (own Sync before own Holdings) | [KairosLoop.t.sol:54](../contracts/test/KairosLoop.t.sol#L54) |
| Reserves + public `coverDebt()` on both sides; health on the site; `scripts/health.ts` | [KairosVault.sol:196](../contracts/src/KairosVault.sol#L196), [KairosReactive.sol:179](../contracts/src/KairosReactive.sol#L179) |
| Timestamps, never block counts (test fails if `block.number` is in `src/`) | [NoBlockNumber.t.sol](../contracts/test/NoBlockNumber.t.sol) |
| Live-doc differences we found (debt semantics, reserves vs balance, fees, gas floors) | [SDK-NOTES.md](SDK-NOTES.md) |

## Usefulness

Rebalancing to a target weight is the most common standing instruction in asset management, and on-chain it still
needs a keeper bot or a human. Kairos makes it a reaction: two-sided, continuous, back to the same target every time.
Who would use it: LP and yield vaults holding a ratio, DAO treasuries with a policy split, index baskets.
It is **not** a stop-loss, a bridge, a queue or an alert (README §What Kairos is not).

## Craft

- 38 Foundry tests on the **real** v2-core pair: subscriptions, auth, policy table with band edges, payload decoding,
  real fill, skips without reverts, size cap, fuzzed sizing, timestamp boundaries, feedback ordering, skewer behaviour,
  `coverDebt`. `cd contracts && forge test`.
- Cross-fork rehearsal: the deploy and a full loop were run against anvil forks of Base Sepolia **and** Lasna, calling
  the real system contract and the real proxy address ([sim-network.ts](../scripts/sim-network.ts)).
- Playwright judge test at 360 px and desktop ([judge.spec.ts](../web/e2e/judge.spec.ts)).
- CI: forge build + test, typechecks, web build, secret scan (tree + history), gitleaks.
- Honest latency method with error bars ([LATENCY.md](LATENCY.md)); self-audit ([SELF-AUDIT.md](SELF-AUDIT.md)).
