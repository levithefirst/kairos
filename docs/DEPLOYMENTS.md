# Deployments

Deployed 15 Nov 2026 by `npm run deploy` (idempotent; state in [`deployments/state.json`](../deployments/state.json)).
Base Sepolia deploy block 59096982, Lasna deploy block 8404049.

| Contract | Chain | Address | Explorer | Sourcify |
|---|---|---|---|---|
| KairosVault | Base Sepolia | `0x52af0313387d9b30120376e6a8ffd86ed65ba211` | [explorer](https://sepolia.basescan.org/address/0x52af0313387d9b30120376e6a8ffd86ed65ba211) | [exact_match](https://repo.sourcify.dev/84532/0x52af0313387d9b30120376e6a8ffd86ed65ba211) |
| KairosReactive | Reactive Lasna | `0x64a62b3e357A39C4376615Feeb7cb9c66c16CcB6` | [explorer](https://lasna.reactscan.net/address/0x64a62b3e357A39C4376615Feeb7cb9c66c16CcB6) | [exact_match](https://repo.sourcify.dev/5318007/0x64a62b3e357A39C4376615Feeb7cb9c66c16CcB6) |
| KairosSkewer | Base Sepolia | `0xa6796f3a4c70a26d736c2895f56d0c6cfec8401b` | [explorer](https://sepolia.basescan.org/address/0xa6796f3a4c70a26d736c2895f56d0c6cfec8401b) | [exact_match](https://repo.sourcify.dev/84532/0xa6796f3a4c70a26d736c2895f56d0c6cfec8401b) |
| UniswapV2Pair (kETH/kUSD), canonical v2-core | Base Sepolia | `0xAebc90AD9703155161D85011979a3Db9A8d34E02` | [explorer](https://sepolia.basescan.org/address/0xAebc90AD9703155161D85011979a3Db9A8d34E02) | [exact_match](https://repo.sourcify.dev/84532/0xAebc90AD9703155161D85011979a3Db9A8d34E02) |
| UniswapV2Factory, canonical v2-core | Base Sepolia | `0x2ddcad31660466c428d561e2f9be3a162b3c0627` | [explorer](https://sepolia.basescan.org/address/0x2ddcad31660466c428d561e2f9be3a162b3c0627) | [exact_match](https://repo.sourcify.dev/84532/0x2ddcad31660466c428d561e2f9be3a162b3c0627) |
| kETH (DemoToken) | Base Sepolia | `0x33959e23ea812c5cda2b56ccd431e0091988c781` | [explorer](https://sepolia.basescan.org/address/0x33959e23ea812c5cda2b56ccd431e0091988c781) | [exact_match](https://repo.sourcify.dev/84532/0x33959e23ea812c5cda2b56ccd431e0091988c781) |
| kUSD (DemoToken) | Base Sepolia | `0x1b0baa9c0dd74e973532fb64188d733892dafc0d` | [explorer](https://sepolia.basescan.org/address/0x1b0baa9c0dd74e973532fb64188d733892dafc0d) | [exact_match](https://repo.sourcify.dev/84532/0x1b0baa9c0dd74e973532fb64188d733892dafc0d) |

All seven are **Sourcify-verified, exact_match** (`bash scripts/verify.sh`, no API key), including the unmodified
Uniswap v2-core factory and pair at their own `=0.5.16` pragma.

Token order in the pair: `token0 = kUSD`, `token1 = kETH` (`ethIsToken0: false`). Contracts work in token0
weight; the site and docs show kETH weight (`10000 − w`). At 50/50 the two are identical.

## Wiring checks (all passed)

- KairosReactive was **precomputed** at `0x64a62b3e357A39C4376615Feeb7cb9c66c16CcB6` from the deployer's Lasna nonce (0)
  before the vault was deployed, and landed exactly there (creation tx
  [0xb5222c…4280](https://lasna.reactscan.net/tx/0xb5222cff8a9a6becc4d9447656ca53a46eac16d31ec2eaf6f9441086aee94280)).
- `KairosVault._CALLBACK_SENDER()` == KairosReactive; `_SERVICE_PROVIDER()` == the Base Sepolia callback proxy.
- Subscriptions are live: the first skew produced a Lasna `PolicyDecision` + `RebalanceRequested` and a vault swap
  ([LATENCY.md](LATENCY.md)).
- First live loop: 1,579 ms full, 5 Base blocks origin → callback. After it: `rebalanceCount 1`, weight 5000 bps,
  `requestCount 1` (the vault's own Sync did not trigger a second request), `pending false`, debt 0 on both sides.

## Fixed infrastructure

| | Address |
|---|---|
| Base Sepolia callback proxy | `0x476F44b11F5C942c58f4c8E3d0300E5710743585` |
| Lasna system contract | `0x8888888888888888888888888888888888888888` |
| Deployer (throwaway testnet key, owns vault + reactive) | `0xa71Ec4CE4E12b83D28E527e23F30cf13aD663910` |
| Guest relayer (key only in Vercel env) | `0x3E758dA840452805B6bD3A6fD1048E7BFeD2E34b` |

## Policy as deployed

| | Vault (Base) | Reactive (Lasna) |
|---|---|---|
| target / band | 5000 / ±150 bps | 5000 / ±150 bps |
| cooldown | 3 s (timestamp) | 3 s (Lasna timestamp) |
| other | slippage ≤ 100 bps, trade ≤ 2500 bps of value | pending timeout 20 s, dust < 0.0033 kETH (≈10 kUSD, token1 units), callback gas 600,000 |
| skewer | ±800 bps around the 3,000 kUSD/kETH anchor, 10 s cooldown | |

## Actual spend (15 Nov 2026)

| Item | Amount |
|---|---|
| Funding received (Base Sepolia) | 0.6 ETH |
| → lREACT faucet (`scripts/faucet-lreact.sh 0.25`) | 0.25 ETH → 25 lREACT |
| Base deploy, incl. 0.01 ETH proxy reserves + 0.01 ETH vault balance | ≈ 0.0201 ETH (≈ 0.0001 of it gas) |
| Lasna: KairosReactive deploy | 2 lREACT reserve + 0.163 lREACT gas (1.63M gas) |
| Lasna: reserve top-up to KairosReactive | 8 lREACT |
| 11 live loops (1 + 10-run batch) | ≈ 0.048 lREACT each on Lasna; Base gas negligible |
| Remaining on the deployer | ≈ 0.33 ETH, ≈ 14.8 lREACT (for `npm run topup`) |

Relayer: already held 0.075 ETH after funding the deployer, so the deploy did not send it more.
