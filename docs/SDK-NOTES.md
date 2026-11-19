# SDK notes: reactive-lib-omni and live docs vs. the build brief

Library pinned: `Reactive-Network/reactive-lib-omni` @ `3ade0dcf1d27e67e5783ef807e73a1b9e0c0cce8` (read in full before
writing code). Live docs read on 15 Nov 2026: dev.reactive.network (Origins & Destinations, Reactive Contracts,
Callback Contracts, Economy, Reactive Mainnet / Lasna Testnet).

## Confirmed as briefed

- System contract `0x8888…8888` on Lasna; `AbstractReactive` provides `SYSTEM`, `REACTIVE_IGNORE`, `onlySystem`
  (which is `_onlyServiceProvider()` against SYSTEM).
- `SYSTEM.subscribe(chainId, contract, topic0..3)`; `SYSTEM.requestCallbackV_1_0(CallbackConfiguration_V_1_0{chainId,
  recipient, gasLimit (uint64), payload})`.
- `LogRecord` has no timestamp. `txHash` and `blockHash` are `uint256`, `opCode` is the topic count.
- `AbstractCallback(callbackProxy, callbackSender)` with immutable `_CALLBACK_SENDER`, `onlyCallbackSender(addr)`,
  plus `onlyServiceProvider`. The proxy overwrites the first 160 bits of the payload's first argument with the requesting
  reactive contract's address.
- `_coverDebt()` is internal; both Kairos contracts expose a public `coverDebt()`.
- Base Sepolia callback proxy `0x476F44b11F5C942c58f4c8E3d0300E5710743585`; Lasna chain id 5318007, RPC
  `https://lasna-rpc.rnk.dev/`, explorer `https://lasna.reactscan.net/` (tx URLs `/tx/<hash>`, addresses `/address/<addr>`).
- lREACT faucet on Base Sepolia `0x2afaFD298b23b62760711756088F75B7409f5967`, 1 ETH → 100 lREACT, max 5 ETH per tx.

## Additions and differences found in the live docs / on-chain

| Topic | What we found | What Kairos does |
|---|---|---|
| Debt | **Any** debt > 0 stops execution (no `react()`, no callbacks) until settled. Contract status flips via `BlacklistContract` / `WhitelistContract` events. | Health card and `scripts/health.ts` show debt on both sides; `health.ts` calls `coverDebt()` when > 0. |
| Reserves vs balance | `depositTo(address)` on the system contract / proxy credits *reserves*; a plain transfer only raises the contract's balance, which is settled via `pay()` when charged. Both expose `reserves(address)` and `debt(address)`. | Vault gets 0.01 ETH via `proxy.depositTo` **and** 0.01 ETH balance; reactive gets its lREACT as balance (payable constructor). Health shows balance + reserves. |
| Fees | fee = max(gasprice, basefee) × coeff/1000 × (gasUsed + extraGas). Lasna: coeff 1000, extraGas 100,000, gas price 100 gwei (read 15 Nov). Base proxy: coeff 1100, extraGas 80,000, maxChargeGas 50,000. | Budgeted ≈ 0.053 lREACT per loop (three react() runs: 147k + 42k + 38k gas). HANDOFF asks for 0.5 ETH total. |
| Gas limits | react() capped at 900,000 gas; callbacks below 100,000 gas are ignored; the proxy withholds `_extraGas` + `_maxChargeGas` from the forwarded gas. | Callback gas limit 600,000 (measured ~258k on the fork). `setCallbackGasLimit` bounded to [200k, 3M]. |
| Failed execution | Reverting `react()` and failed callbacks are still billed. | `react()` never reverts on unknown logs; the vault never reverts on policy failures (emits `RebalanceSkipped`). |
| Callback-request event | The system contract emits `0xef94dbc6…` with topics (chainId, requester, recipient) and data `(uint8 version, bytes config)`. | `scripts/sim-network.ts` decodes it to drive the local fork simulator. |
| "Reactive Signer" wording | The Origins page says destination contracts check the proxy and "the original sender from Reactive Network". The Callback Contracts page is explicit that the injected first argument is the **reactive contract's address**. | We follow the Callback Contracts page (and the library): `onlyCallbackSender(reactiveAddress)`. Verified on forks: the real proxy address with a wrong injected sender reverts `CallbackNotAuthorized`. |
| Public Base RPC | `sepolia.base.org` caps `eth_getLogs` at 200 blocks. | Logs are read from `base-sepolia-rpc.publicnode.com` (5k range, also has websockets); txs go to `sepolia.base.org`. |
| Address coincidence | CREATE addresses depend only on (deployer, nonce), so a Lasna contract and a Base contract deployed at the same nonce share an address (seen on the forks: KairosReactive = kETH). | Harmless. Did not occur on testnet: the faucet call used Base nonce 0, so kETH is at nonce 1. |
| Priority fee on Lasna | `eth_maxPriorityFeePerGas` returns `0x0`, but `eth_sendRawTransaction` rejects a tip of 0 ("gas tip cap 0, minimum needed 1"). viem trusts the RPC and fails with "Missing or invalid parameters"; cast picks its own tip and works. Found when the first live KairosReactive deploy failed before sending anything (nonce stayed 0). | The reactive contract was deployed with `cast send --create` at nonce 0 (landing on the precomputed address); every viem write to Lasna now passes explicit fees (`LASNA_FEES` in `scripts/lib/env.ts`: 1 gwei tip). Setting the tip on the viem chain definition was not honoured by `prepareTransactionRequest` in viem 2.57.20. |
| Lasna block time vs Base | Lasna (CometBFT) block timestamps are whole seconds and run behind Base's clock: in the 50-run batch of 18 Nov the Lasna react block was stamped 0.6–1.8 s *before* the Base origin block's time in 50 of 50 runs. | Cross-chain timestamp differences are not used as latency. Per-leg latency is client-observed (one clock); the on-chain figure is Base-only (block delta × 200 ms, exact). Raw Lasna timestamps are kept in the CSV. |
| Late callback (19 Nov) | A react() at Lasna block 8,756,018 (tx `0x07f37140…c5f7a5`, 20:26:15 WAT) emitted its callback request to the vault (gas 600,000). The Base Sepolia callback sender (`0xF7E866D7…1DDb`, the sender of every Kairos callback) sent no transaction from 19:53:33 WAT (Base block 60,962,722, nonce 6,939) until 21:36:26 WAT (block 60,993,588), about 1 h 43 min, while Lasna kept emitting callback requests to Base Sepolia from many contracts. It then cleared a backlog, and our callback landed at 21:37:01 WAT (Base block 60,993,763, tx `0xe1bac69e…6dca1a`), 70 min late. By then the vault was back in band (a later pool move), so it emitted `RebalanceSkipped("in-band")`; react() mirrored that and cleared `pending` (Lasna tx `0xaae47a4f…9c3a`, `PendingCleared(originTx)`). No debt on either side throughout. | `KairosReactive` ignores a pending request after 20 s, so the next pair Sync re-requests. The site decides "delivered" from the vault's own Rebalanced/RebalanceSkipped log for the latest request (searched up to ~3.3 h after the origin), not from the pending flag or the request/swap counters (a skipped callback never increments `rebalanceCount`). It flags a missing callback, offers `/api/retry` (`pair.sync()`) only when the vault is out of band, and rests the guest skew while Reactive's Base sender is idle. |
| Base Sepolia block time | Exactly 200 ms: 100,000 consecutive blocks spanned 20,000 s (measured 18 Nov). | A Base block number is a millisecond clock for Base-to-Base intervals. |
| react() billing, measured | On blocks holding one react() of ours, the charge equals `basefee × (tx gasUsed − overhead + 100,000)` with overhead 59,943–59,967 gas (17 blocks). | Lasna cost per loop is priced per react() tx from receipts with this calibration (gen-numbers.ts), so a react() sharing a block with another is still attributed exactly. |

