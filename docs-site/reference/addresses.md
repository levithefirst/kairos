# Contract addresses

<p class="lede">Every contract Kairos runs on, network by network, with a link to its explorer page so you can check the code and the history yourself. All of them are Sourcify-verified with an exact match.</p>

## Mainnet, real money

| Contract | Network | Address |
|---|---|---|
| KairosVaultMainnet | Base (8453) | [`0xc624d8be3f5e237a0ca3eb431cdd85fae0011be2`](https://basescan.org/address/0xc624d8be3f5e237a0ca3eb431cdd85fae0011be2) |
| KairosReactiveMainnet (drives Base) | Reactive mainnet (1597) | [`0x64a62b3e357a39c4376615feeb7cb9c66c16ccb6`](https://reactscan.net/address/0x64a62b3e357a39c4376615feeb7cb9c66c16ccb6) |
| Uniswap V2 WETH/USDC pair, watched and traded | Base | [`0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C`](https://basescan.org/address/0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C) |
| Reactive callback proxy | Base | [`0xCc780DdE33f56f55dE778D42c930959374a4a068`](https://basescan.org/address/0xCc780DdE33f56f55dE778D42c930959374a4a068) |
| KairosVaultMainnet | Arbitrum (42161) | [`0x1b0baa9c0dd74e973532fb64188d733892dafc0d`](https://arbiscan.io/address/0x1b0baa9c0dd74e973532fb64188d733892dafc0d) |
| KairosReactiveMainnet (drives Arbitrum) | Reactive mainnet (1597) | [`0x1b0baa9c0dd74e973532fb64188d733892dafc0d`](https://reactscan.net/address/0x1b0baa9c0dd74e973532fb64188d733892dafc0d) |
| Uniswap V2 WETH/USDC pair | Arbitrum | [`0xF64Dfe17C8b87F012FCf50FbDA1D62bfA148366a`](https://arbiscan.io/address/0xF64Dfe17C8b87F012FCf50FbDA1D62bfA148366a) |

::: info Why two contracts share an address
The Arbitrum vault and the Reactive contract that drives it really do have the same address, on two different chains. Both were the deployer's second transaction (nonce 2) on their chain, and a CREATE address depends only on the deployer and the nonce. They are different contracts.
:::

The Base policy targets 50% WETH with a band of ±2 bps of weight, a maximum slippage of 50 bps, a maximum trade of 50% of the vault and a 30 s cooldown. Arbitrum runs the same policy with an 8 bps band, because its pair is noisier. The first Base loop: [market move](https://basescan.org/tx/0xec38e234acdabe11dd8a41dfe72e1dd12dde3c6ceb69a9c3f3a64a5e1fe47b0b), [Reactive decision](https://reactscan.net/tx/0x68d93faf4555f34d9254ce203b6101616fc3c70ca805ac28e470ada6f66cbd9d), [vault rebalance](https://basescan.org/tx/0x8509d2402e82b33e86173b8cd76325b9070c6d7335a2db597d73ef2fa62e2de5), one second apart.

## v2, the testnet loop (Base Sepolia + Reactive Lasna)

| Contract | Network | Address |
|---|---|---|
| KairosVault | Base Sepolia (84532) | [`0x77cac8d08f8a1e9b5748260be28374a60cd5d1e5`](https://sepolia.basescan.org/address/0x77cac8d08f8a1e9b5748260be28374a60cd5d1e5) |
| KairosReactive | Lasna (5318007) | [`0x2DDcad31660466c428d561e2f9bE3A162b3c0627`](https://lasna.reactscan.net/address/0x2DDcad31660466c428d561e2f9bE3A162b3c0627) |
| KairosSkewer, permissionless `skew()` | Base Sepolia | [`0xa6796f3a4c70a26d736c2895f56d0c6cfec8401b`](https://sepolia.basescan.org/address/0xa6796f3a4c70a26d736c2895f56d0c6cfec8401b) |
| KairosFaucet, public demo tokens | Base Sepolia | [`0xfa97f156db95d565f3d6ceb29c2e35d2d3813ffd`](https://sepolia.basescan.org/address/0xfa97f156db95d565f3d6ceb29c2e35d2d3813ffd) |
| KeeperVault, the keeper baseline | Base Sepolia | [`0x3b8ba2c9805caec71355f11338da5f425d09cd87`](https://sepolia.basescan.org/address/0x3b8ba2c9805caec71355f11338da5f425d09cd87) |
| Uniswap V2 pair kETH/kUSD | Base Sepolia | [`0xAebc90AD9703155161D85011979a3Db9A8d34E02`](https://sepolia.basescan.org/address/0xAebc90AD9703155161D85011979a3Db9A8d34E02) |
| Callback proxy | Base Sepolia | [`0x476F44b11F5C942c58f4c8E3d0300E5710743585`](https://sepolia.basescan.org/address/0x476F44b11F5C942c58f4c8E3d0300E5710743585) |

## v3, priced by Chainlink

| Contract | Network | Address |
|---|---|---|
| KairosVaultV3 | Base Sepolia | [`0x65ebbfe2d2b7b279fc746110cf2b32cd768733c1`](https://sepolia.basescan.org/address/0x65ebbfe2d2b7b279fc746110cf2b32cd768733c1) |
| KairosReactiveV3 | Lasna | [`0x52af0313387d9b30120376e6a8ffd86ed65ba211`](https://lasna.reactscan.net/address/0x52af0313387d9b30120376e6a8ffd86ed65ba211) |
| OraclePool, testnet demo venue | Base Sepolia | [`0xb511263aca2ae9d20b67afc08076d49e7ed60a9d`](https://sepolia.basescan.org/address/0xb511263aca2ae9d20b67afc08076d49e7ed60a9d) |
| Chainlink ETH/USD aggregator | Base Sepolia | [`0xa24A68DD788e1D7eb4CA517765CFb2b7e217e7a3`](https://sepolia.basescan.org/address/0xa24A68DD788e1D7eb4CA517765CFb2b7e217e7a3) |
| Chainlink ETH/USD proxy | Base Sepolia | [`0x4aDC67696bA383F43DD60A9e78F2C97Fbbfc7cb1`](https://sepolia.basescan.org/address/0x4aDC67696bA383F43DD60A9e78F2C97Fbbfc7cb1) |

## Pilot, the AI policy agent

| Contract | Network | Address |
|---|---|---|
| PolicyRegistry | Base Sepolia | [`0x1d68715b8d9e47426f443c5e0b91134e78c2a22b`](https://sepolia.basescan.org/address/0x1d68715b8d9e47426f443c5e0b91134e78c2a22b) |
| PilotVault (AI-steered) | Base Sepolia | [`0x7ff1bffbe7b954167c2c630bccbebddb72ca43c4`](https://sepolia.basescan.org/address/0x7ff1bffbe7b954167c2c630bccbebddb72ca43c4) |
| KairosPilotReactive | Lasna | [`0x190864e5bbf517b04c677ba2be44707524ea6d82`](https://lasna.reactscan.net/address/0x190864e5bbf517b04c677ba2be44707524ea6d82) |
| Agent signer (low privilege) | Base Sepolia | [`0xdcF71F397cA98c5697d252C2C5eC682E4F184b54`](https://sepolia.basescan.org/address/0xdcF71F397cA98c5697d252C2C5eC682E4F184b54) |
| Twin KairosVaultV3 (fixed band 50, target 5000) | Base Sepolia | [`0xfa649a297fd89302fa82941d36e031c7f77ec1b9`](https://sepolia.basescan.org/address/0xfa649a297fd89302fa82941d36e031c7f77ec1b9) |
| Twin KairosReactiveV3 | Lasna | [`0xeccf0fd1cd4c0e3111cba71d10efa858f0504686`](https://lasna.reactscan.net/address/0xeccf0fd1cd4c0e3111cba71d10efa858f0504686) |
