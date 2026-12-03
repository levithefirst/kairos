# Kairos mainnet mirror (real money)

Same v2 design as the testnet (Uniswap V2 pair + Reactive callback), on **Base mainnet (8453)** with real WETH and
native USDC, decided by a reactive contract on **Reactive mainnet (1597)**. Only change vs testnet: band floor 2 bps
(see `contracts/src/mainnet/README.md`). Deployed 3 Dec 2026, ~09:42–09:47 WAT.

## Addresses (both Sourcify `exact_match`)

| Contract | Chain | Address |
|---|---|---|
| KairosVaultMainnet | Base 8453 | [`0xc624d8be3f5e237a0ca3eb431cdd85fae0011be2`](https://basescan.org/address/0xc624d8be3f5e237a0ca3eb431cdd85fae0011be2) · [Sourcify](https://repo.sourcify.dev/8453/0xc624d8be3f5e237a0ca3eb431cdd85fae0011be2) |
| KairosReactiveMainnet | Reactive 1597 | [`0x64a62b3e357a39c4376615feeb7cb9c66c16ccb6`](https://reactscan.net/address/0x64a62b3e357a39c4376615feeb7cb9c66c16ccb6) · [Sourcify](https://repo.sourcify.dev/1597/0x64a62b3e357a39c4376615feeb7cb9c66c16ccb6) |
| Uniswap V2 WETH/USDC pair (watched + traded) | Base | [`0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C`](https://basescan.org/address/0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C) |
| Reactive callback proxy | Base | `0xCc780DdE33f56f55dE778D42c930959374a4a068` |

Policy: target 50% WETH, band ±2 bps of weight (≈ ±0.08% ETH price), max slippage 50 bps, max trade 50% of vault,
cooldown 30 s; reactive gates: cooldown 30 s, pending timeout 300 s, dust 0.0001 USDC; callback gas limit 700k.
Band sizing: 24 h of real Syncs on the pair (254 Syncs/day) → 2 bps ≈ 30–45 natural rebalances/day.

## First live loop (no keeper)

| Origin Sync (Base) | Reactive decision (1597) | Callback rebalance (Base) | Weight | Origin → callback |
|---|---|---|---|---|
| [0xec38e2…7b0b](https://basescan.org/tx/0xec38e234acdabe11dd8a41dfe72e1dd12dde3c6ceb69a9c3f3a64a5e1fe47b0b) | [0x68d93f…bd9d](https://reactscan.net/tx/0x68d93faf4555f34d9254ce203b6101616fc3c70ca805ac28e470ada6f66cbd9d) | [0x8509d2…2de5](https://basescan.org/tx/0x8509d2402e82b33e86173b8cd76325b9070c6d7335a2db597d73ef2fa62e2de5) | 50.07% → 50.00% | 1 s |

All loops: `docs/data/mainnet-loops.json` (recorder: `npx tsx scripts/mainnet-loops.ts --watch`).

**Honest note:** the very first request ([reactive 0x310878…](https://reactscan.net/tx/0x31087866fb695e923a36513203740f7c264d8df5144c2707dfcb44ac58a1aafe))
was delivered with a 400k gas limit and ran out of gas inside the USDC transfer
([callback 0x0a31eb…](https://basescan.org/tx/0x0a31ebcc4d568f1afc0c0351cd92aa29ffbd022589433e2665ee7ad29865780c), `CallbackFailure`,
cost 0.0000021 ETH): the proxy spends ~80k of the relayer's limit before calling the vault. Fixed by
`setCallbackGasLimit(700000)` ([0x3c38fa…](https://reactscan.net/tx/0x3c38fa839df6ee88492c367c512f099449368642c303342607ecdc4930325d1b)); the next out-of-band Sync rebalanced cleanly.

## Costs (ETH ≈ $1,571)

| Item | ETH / REACT | ≈ USD |
|---|---|---|
| Vault seed: 0.00127 ETH → 1.989835 USDC (router, min out) + 0.00127 ETH wrapped | 0.00254 ETH | $3.99 (still owned, in the vault) |
| REACT: 0.00006 ETH → 30.02 wREACT (V2 WETH→USDC→REACT, min out) | 0.00006 ETH | $0.094 |
| Token Portal bridge 30.02 wREACT → 30.02 REACT on 1597 (fee refunded above basefee×gas_fee) | ≈ 0.00001 ETH | ≈ $0.016 |
| Callback reserve: proxy `depositTo(vault)` 0.0002 + vault balance 0.0001 | 0.0003 ETH | $0.47 |
| All Base gas (13 txs incl. vault deploy) | 0.0000216 ETH | $0.034 |
| Reactive deploy (with 10 REACT funding) + setCallbackGasLimit | 0.177 REACT gas | ≈ $0.0003 |
| **Total ETH out of the deployer** | **0.0029316 ETH** | **≈ $4.61** |

Deployer left: 0.0072432 ETH (≈ $11.38) on Base, 19.85 REACT on Reactive mainnet; reactive contract holds ≈ 9.96 REACT.

## Reproduce / operate

- `contracts/test/mainnet/MainnetFork.t.sol` — full flow on Base and Arbitrum forks (`BASE_FORK_RPC`, `ARB_FORK_RPC`).
- `scripts/mainnet-deploy.ts <plan|buy|bridge-react|vault|fund|reactive|set-gas|bridge-arb|status> [--chain base|arbitrum]`
  (key read from the env file into memory only; `MAINNET_RPC_OVERRIDE=<anvil fork>` dry-runs the same txs).
- `scripts/mainnet-verify.sh base` — Sourcify (Reactive 1597 is supported).

## Arbitrum leg (deployed 3 Dec 2026, ~09:57–10:00 WAT)

Same contracts and policy except band **8 bps** (the Arbitrum pair is noisier: ≈ 670 Syncs/day → ≈ 44 rebalances/day at
8 bps). Callback gas limit 700k from the start. A second reactive contract (one per destination chain; `destChainId`
is immutable). Vault and reactive share an address by coincidence: same deployer, nonce 2 on both chains.

| Contract | Chain | Address |
|---|---|---|
| KairosVaultMainnet | Arbitrum 42161 | [`0x1b0baa9c0dd74e973532fb64188d733892dafc0d`](https://arbiscan.io/address/0x1b0baa9c0dd74e973532fb64188d733892dafc0d) · Sourcify exact_match |
| KairosReactiveMainnet (Arbitrum) | Reactive 1597 | [`0x1b0baa9c0dd74e973532fb64188d733892dafc0d`](https://reactscan.net/address/0x1b0baa9c0dd74e973532fb64188d733892dafc0d) · Sourcify exact_match |
| Uniswap V2 WETH/USDC pair | Arbitrum | `0xF64Dfe17C8b87F012FCf50FbDA1D62bfA148366a` |

| Item | ETH / REACT | ≈ USD |
|---|---|---|
| Across Base → Arbitrum 0.0032 ETH ([0xc5c134…9398](https://basescan.org/tx/0xc5c134fb55a4f827405e523cdb179a6226b42193ddf12bd55ea8f5dd4d669398)), relay fee | 0.0000061 ETH | $0.0095 |
| Vault seed (0.00127 ETH → 1.989153 USDC + 0.00127 WETH; owned, in the vault) | 0.00254 ETH | $3.99 |
| Callback reserve (proxy 0.0002 + vault 0.0001) | 0.0003 ETH | $0.47 |
| Arbitrum gas (8 txs) | 0.000066 ETH | $0.10 |
| Reactive deploy (with 10 REACT funding) | 0.174 REACT gas | ≈ $0.0003 |

## Totals (both legs)

ETH out of the deployer: 0.0058441 ETH ≈ **$9.18** (of which $7.98 sits in the two vaults as WETH/USDC and $0.94 is
callback reserve). Left: 0.0040428 ETH on Base (≈ $6.35), 0.000288 ETH on Arbitrum (≈ $0.45), 9.67 REACT on 1597.
