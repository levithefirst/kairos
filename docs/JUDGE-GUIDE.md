# Judge guide

Kairos in 10 seconds: open the site, the hero already shows the last real loop (three hashes, ms). Click **Skew the
pool**: a real swap pushes the vault out of band, `KairosReactive.react()` on Lasna decides, and the vault swaps back
on Base Sepolia, live on screen. No wallet. Prefer your own wallet? Call `skew()` on the skewer's Basescan
*Write Contract* tab; it is permissionless (10 s cooldown).

Live site: **[kairosvault.vercel.app](https://kairosvault.vercel.app)**. The same mapping is in the site's **Judge guide** drawer, with live links.

## Execution (hard gate)

| Evidence | Link |
|---|---|
| A completed loop, three linked hashes | site hero, plus showcase triplets below |
| ≥ 10 recorded runs, p50/p95, method | [LATENCY.md](LATENCY.md): 10/10 passed, p50 2,069 ms, p95 3,606 ms |
| Origin tx: pair `Sync` from a real swap | Basescan link in each run row |
| React tx on Lasna: `PolicyDecision` + `RebalanceRequested` + the system's callback-request event | Reactscan link in each run row |
| Callback tx on Base: `CallbackReceived`, token `Transfer`s, pair `Sync` + `Swap`, vault `Rebalanced` + `Holdings` | Basescan link in each run row |
| Contracts Sourcify-verified on 84532 and 5318007 | [DEPLOYMENTS.md](DEPLOYMENTS.md): all 7 exact_match |

### Showcase triplets

| | ① Origin | ② React | ③ Callback | full ms | on-chain ms |
|---|---|---|---|---:|---:|
| run #8 | [0x5bc7c7cd…3d04](https://sepolia.basescan.org/tx/0x5bc7c7cdbeab34630d7cae032287414b7a0221cf383adb14764b3945dd193d04) | [0xc277c2dd…2c9a](https://lasna.reactscan.net/tx/0xc277c2dd52f03dc119c7464ffefece4d7879c6761d920ae6314e913c30962c9a) | [0xb0208cd3…285e](https://sepolia.basescan.org/tx/0xb0208cd393b9861e324014b5ac75c4050730fc412581b1969c47fa6a9dd6285e) | 1,520 | 1,000 |
| run #1 | [0x523a4cb7…0162](https://sepolia.basescan.org/tx/0x523a4cb717c4f35d6655d11a0dfe49d68663c76a4f3ea8ee3a301dfc9e8f0162) | [0xb9b109c7…5fc4](https://lasna.reactscan.net/tx/0xb9b109c739c400d03fef29591534a504835370e3de0c14c37fb0716913995fc4) | [0x07b3bed3…52c4](https://sepolia.basescan.org/tx/0x07b3bed3644ce842d288b1b7ac09a32dd78cc459394dda338795925dce7a52c4) | 2,069 | 1,600 |
| run #10 | [0xf73749f2…c278](https://sepolia.basescan.org/tx/0xf73749f2352908e90e1e80bc220ac06183f10c3183e08dfec5af555a7b0ac278) | [0x95a9d5d9…f283](https://lasna.reactscan.net/tx/0x95a9d5d9e2afc9e3cdd1bf0c9a9983df428380ceaefbe7d13f98df55e227f283) | [0x0e772fe3…8d17](https://sepolia.basescan.org/tx/0x0e772fe30d5d226b08cb77d764764715eea3db369ad4b7c572675ee49b5b8d17) | 2,084 | 1,600 |

Permissionless trigger: [KairosSkewer → Write Contract → skew()](https://sepolia.basescan.org/address/0xa6796f3a4c70a26d736c2895f56d0c6cfec8401b#writeContract).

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
