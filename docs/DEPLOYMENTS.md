# Deployments

## Current: v2 (deployed 18 Nov 2026)

Deployed by `npm run deploy` from the migrated state (`scripts/migrate-v2-state.py`; v1 files kept in
[`deployments/v1/`](../deployments/v1/)). Tokens, pair, factory and skewer were reused; the vault and the reactive
contract were redeployed together (each holds the other's address as an immutable). Base Sepolia deploy block
60347171, Lasna deploy block 8639073.

| Contract | Chain | Address | Explorer | Sourcify |
|---|---|---|---|---|
| KairosVault (v2: open shares) | Base Sepolia | `0x77cac8d08f8a1e9b5748260be28374a60cd5d1e5` | [explorer](https://sepolia.basescan.org/address/0x77cac8d08f8a1e9b5748260be28374a60cd5d1e5) | [exact_match](https://repo.sourcify.dev/84532/0x77cac8d08f8a1e9b5748260be28374a60cd5d1e5) |
| KairosReactive (v2: policy mirror) | Reactive Lasna | `0x2DDcad31660466c428d561e2f9bE3A162b3c0627` | [explorer](https://lasna.reactscan.net/address/0x2DDcad31660466c428d561e2f9bE3A162b3c0627) | [exact_match](https://repo.sourcify.dev/5318007/0x2DDcad31660466c428d561e2f9bE3A162b3c0627) |
| KeeperVault (keeper baseline) | Base Sepolia | `0x3b8ba2c9805caec71355f11338da5f425d09cd87` | [explorer](https://sepolia.basescan.org/address/0x3b8ba2c9805caec71355f11338da5f425d09cd87) | [exact_match](https://repo.sourcify.dev/84532/0x3b8ba2c9805caec71355f11338da5f425d09cd87) |
| KairosFaucet (public demo tokens) | Base Sepolia | `0xfa97f156db95d565f3d6ceb29c2e35d2d3813ffd` | [explorer](https://sepolia.basescan.org/address/0xfa97f156db95d565f3d6ceb29c2e35d2d3813ffd) | [exact_match](https://repo.sourcify.dev/84532/0xfa97f156db95d565f3d6ceb29c2e35d2d3813ffd) |
| KairosSkewer (permissionless trigger) | Base Sepolia | `0xa6796f3a4c70a26d736c2895f56d0c6cfec8401b` | [explorer](https://sepolia.basescan.org/address/0xa6796f3a4c70a26d736c2895f56d0c6cfec8401b) | [exact_match](https://repo.sourcify.dev/84532/0xa6796f3a4c70a26d736c2895f56d0c6cfec8401b) |
| UniswapV2Pair kETH/kUSD, canonical v2-core | Base Sepolia | `0xAebc90AD9703155161D85011979a3Db9A8d34E02` | [explorer](https://sepolia.basescan.org/address/0xAebc90AD9703155161D85011979a3Db9A8d34E02) | [exact_match](https://repo.sourcify.dev/84532/0xAebc90AD9703155161D85011979a3Db9A8d34E02) |
| UniswapV2Factory, canonical v2-core | Base Sepolia | `0x2ddcad31660466c428d561e2f9be3a162b3c0627` | [explorer](https://sepolia.basescan.org/address/0x2ddcad31660466c428d561e2f9be3a162b3c0627) | [exact_match](https://repo.sourcify.dev/84532/0x2ddcad31660466c428d561e2f9be3a162b3c0627) |
| kETH (DemoToken) | Base Sepolia | `0x33959e23ea812c5cda2b56ccd431e0091988c781` | [explorer](https://sepolia.basescan.org/address/0x33959e23ea812c5cda2b56ccd431e0091988c781) | [exact_match](https://repo.sourcify.dev/84532/0x33959e23ea812c5cda2b56ccd431e0091988c781) |
| kUSD (DemoToken) | Base Sepolia | `0x1b0baa9c0dd74e973532fb64188d733892dafc0d` | [explorer](https://sepolia.basescan.org/address/0x1b0baa9c0dd74e973532fb64188d733892dafc0d) | [exact_match](https://repo.sourcify.dev/84532/0x1b0baa9c0dd74e973532fb64188d733892dafc0d) |

Every contract is **Sourcify exact_match** (`bash scripts/verify.sh`, no API key), including the unmodified Uniswap
v2-core factory and pair at their own `=0.5.16` pragma. Token order in the pair: `token0 = kUSD`, `token1 = kETH`;
contracts work in token0 weight, the site and docs show kETH weight (`10000 − w`).

### Wiring checks (all passed)

- KairosReactive v2 was precomputed at `0x2DDcad31660466c428d561e2f9bE3A162b3c0627` from the deployer's Lasna nonce (3)
  before the vault was deployed, and landed exactly there; `KairosVault._CALLBACK_SENDER()` equals it.
- KairosReactive subscribes to the pair's `Sync` and the vault's `Holdings`, `RebalanceSkipped` and `PolicyUpdated`.
- Both vaults were seeded at exactly 50/50 at the live pool price (10 kETH + 27,653.63 kUSD each), so neither started
  out of band. First v2 live loop: 2,010 ms, 8 Base blocks.
- Address coincidence: KairosReactive v2 (Lasna nonce 3) has the same address as the Uniswap factory on Base (Base
  nonce 3). CREATE addresses depend only on deployer + nonce; harmless.

### v1 retired (18 Nov 2026)

`scripts/retire-v1.ts` paused the v1 vault (`0x52af…a211`) and the v1 reactive contract (`0x64a6…CcB6`) and returned
8.5747 lREACT and 0.01 ETH to the deployer. With no balance, the v1 reactive contract goes inactive at its next charge,
so it no longer pays for every pair `Sync`. v1's recorded runs are kept in [`data/v1-runs.json`](data/v1-runs.json).

## Fixed infrastructure

| | Address |
|---|---|
| Base Sepolia callback proxy | `0x476F44b11F5C942c58f4c8E3d0300E5710743585` |
| Lasna system contract | `0x8888888888888888888888888888888888888888` |
| Deployer (throwaway testnet key, owns vault policy + reactive gates) | `0xa71Ec4CE4E12b83D28E527e23F30cf13aD663910` |
| Guest relayer (key only in Vercel env) | `0x3E758dA840452805B6bD3A6fD1048E7BFeD2E34b` |
| Keeper bot (baseline only, key in `.secrets/keeper.env`, gitignored) | `0xA1A47E7121D3B72150B1F7Bc63e9869c75FD4B93` |

## Policy as deployed

| | KairosVault / KeeperVault (Base) | KairosReactive (Lasna) |
|---|---|---|
| target / band | 5000 / ±150 bps, owner-set via `setTargetAndBand` (bounds 1000–9000 / 50–1000) | mirrored from the vault's `PolicyUpdated` |
| cooldown | 3 s (timestamp) | 3 s (Lasna timestamp), owner `setGates` |
| other | slippage ≤ 100 bps, trade ≤ 2500 bps of value | pending timeout 20 s, dust < 0.0033 kETH, callback gas 600,000 |
| skewer | ±800 bps around the 3,000 kUSD/kETH anchor, 10 s cooldown | |

## Spend

| Item | Amount |
|---|---|
| 15 Nov: funding received | 0.6 Base Sepolia ETH; 0.25 → 25 lREACT via the faucet |
| 15 Nov: v1 deploy | ≈ 0.0201 ETH (incl. 0.02 reserves), 2.163 lREACT (incl. 2 reserve) |
| 18 Nov: v2 deploy (vault, faucet, keeper vault + deposits, reactive) | 0.0300 ETH (incl. 0.02 vault reserves, 0.01 keeper gas), 2.1746 lREACT (incl. 2 reserve) |
| 18 Nov: reactive top-up | 8 lREACT |
| Per loop, measured over 50 runs | see the cost row in [LATENCY.md](LATENCY.md#kairos-vs-a-keeper-bot) |
| Funds now | `npm run balances` |
