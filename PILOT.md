# Kairos Pilot: an AI policy agent inside a Reactive loop (Reactive Meets AI)

Kairos v3 (Chainlink-priced vault on Base Sepolia + reactive contract on Lasna) is a dependency. The AI module is new:
`contracts/src/pilot/`, `agent/pilot-agent.ts`, `scripts/pilot-*.ts|sh`, `contracts/test/pilot/`.

## Loop (no keeper)
1. Chainlink ETH/USD `AnswerUpdated` on Base Sepolia →
2. `KairosPilotReactive` (Lasna) updates on-chain EWMA features (volatility, drift) and calls back `PolicyRegistry.onPrice` →
3. in that one callback the registry activates a pending AI policy whose veto window passed (or drops a vetoed one), applies the
   fallback policy if the agent stayed silent past the timeout, emits `PolicyRequested` for the agent, and rebalances the vault →
4. the agent (Gemini, Mistral/Kimi fallbacks, else a flagged deterministic rule) returns strict JSON, signs an EIP-712
   `PolicyUpdate` with its own low-privilege key and calls `submitPolicy` →
5. the registry enforces signer, hard bounds, max step, min interval, nonce replay protection, and caps the band to within ±50% of
   the on-chain neural scorer (`PilotScorer`, 2→3 ReLU→1, fixed point). The owner can `veto()` during the window.

## Deployed (Base Sepolia 84532 / Lasna 5318007), all Sourcify `exact_match`

| Contract | Address |
|---|---|
| PolicyRegistry | `0x1d68715b8d9e47426f443c5e0b91134e78c2a22b` |
| PilotVault (AI) | `0x7ff1bffbe7b954167c2c630bccbebddb72ca43c4` |
| KairosPilotReactive (Lasna) | `0x190864e5bbf517b04c677ba2be44707524ea6d82` |
| OraclePool / pETH / pUSD | `0x6903c572b052fa75935e2bdac3afe5d9f837413a` / `0x3f9c55057798c5d790f892352738fd448e6120cc` / `0xad6047296c058ae53a57c13e75e0a238d2888de2` |
| Agent signer | `0xdcF71F397cA98c5697d252C2C5eC682E4F184b54` |
| Twin KairosVaultV3 (fixed band 50 / target 5000) | `0xfa649a297fd89302fa82941d36e031c7f77ec1b9` |
| Twin KairosReactiveV3 (Lasna, same Chainlink aggregator) | `0xeccf0fd1cd4c0e3111cba71d10efa858f0504686` |
| Twin OraclePool / tETH / tUSD | `0xcd0c105eb6b53c20c61ff3e3b7540f6efede769e` / `0xc9ef646e08623ddd3a076429372db61231ef8469` / `0xd9a45bce5e414d7f1dc5cca895c7aa55a939b1a2` |
| Chainlink ETH/USD aggregator (Base Sepolia) | `0xa24A68DD788e1D7eb4CA517765CFb2b7e217e7a3` |

### Guardrail evidence (live)
| What | Tx |
|---|---|
| Agent-signed out-of-bounds policy (band 600 > 500): eth_call reverts `OutOfBounds`, mined as reverted | `0x7752731418a02f24316b2a273536e9c816334bf837806e8dc06a2286b4c0c46d` |
| Valid agent-signed policy | `0xfa86a39c73375d865ccbe87fa754c040f44689be1dca9686ad60a191c2514637` |
| Owner veto of that policy inside the 60 s window | `0x6e42926c8074f6d7a9fd84fa97f756744a3249fbf3d26c95d9eaa2f04f148266` |
| First live loop: Chainlink round → Reactive callback → PolicyRequested | `0x321f27b9f443028ae1ae19beb681ae9c692404e55667ea7b79cce3ecccff97af` |
| Agent (Gemini) submitPolicy for request #1 | `0xaaedb77c4492a6d0c56d811ebebcf7a69edab40495453faf3f7f2562176b5951` |
| Next round's callback activates it (PolicyActivated) | `0x3f9585d713dc6383909f51d65e2bf24497abd7a43dc83efe1e977bdc19a40f62` |
| Pilot reactive lREACT top-up (Lasna) | `0x4785f49211da29e3f2c0eef0feda5580162b88a58a7a54e150f84b2e57c1a487` |

Every PolicyRequested / PolicyProposed / PolicyActivated / FallbackApplied / ScorerCapped / PolicyVetoed / Rebalanced event, with its
tx hash, is in `docs/data/pilot-events.jsonl`; every agent decision with full reasoning (hash on-chain) is in `docs/data/pilot-decisions.jsonl`.

### Deploy txs (Pilot)
| Step | Tx |
|---|---|
| deploy pETH | `0xd3a1c6df53dab2bed8c26af4d3149e6103e2a088cba7497537ef514e8272e8f6` |
| deploy pUSD | `0x76a8269547e1039b738698aa7dafe9cea9a4791fcd7b92f3ce3e9cff256ac8db` |
| deploy OraclePool | `0xd9a97f97feda77d8f35529ad423766ff0038e7f3fc37ff0bbd3321bed58bc0d7` |
| mint pool pETH | `0x821d23a8bb9ba607ef8ed40fa5870bb2b09dabccea7cef9cc6515b172a65de8f` |
| mint pool pUSD | `0x497830eca4a09079b73acc07a42c246760f9b855be829b83216a323e4470db2d` |
| deploy PilotVault | `0xa03b0f6658012f659bf588b1f8863f16e84901f31113fd1d8686955f017dec42` |
| deploy PolicyRegistry | `0x6e3249ead610227b9c2ce4447d6e8bdfdf765227f2682f591250641382cdb3f0` |
| vault.setRegistry | `0xf2281b19176bcf3a90b0852591ef221edd340b2f47e10d281a1460b81288dd71` |
| mint 10 pETH | `0x98cd0ae92c2cbc5629ef367a80bf03fb4ee66b4e0e1b3cd7175f8ad2ee8db4a4` |
| mint pUSD | `0x83409beba3c157d35d74bfd95a7800af09d57c29cf66314ea74046749fef2ad5` |
| approve pETH | `0xa7eed620af37e06a659977d75a84273a868b702e3f40e799babe2273c6722254` |
| approve pUSD | `0x6099e0c4d8286df280fc88f3fe3fb160c865d3b826b13af2aeabccca9ec4c541` |
| vault.deposit | `0xacf8e9971c357d125b97cc022a6dd7912da08599ab0c98a661f492b737e81033` |
| proxy.depositTo(registry) | `0x7248b3e6419caab59d23185a363d314e542fc009594bd703f11d6a1f1eafe5c4` |
| fund registry | `0x126e29e1681eb0abd3f5680bab4e4a174aaaaaea764b97367e215b3e9479d463` |
| fund agent gas | `0xb081bd733522c0ee7937d1c5021435a44bb2045496bbf68f8c79e9720805874f` |
| deploy KairosPilotReactive | `0xe9afc7a32d1d243c8c7ba23074a492caf2596f4c679d3fe8265bf511db07af04` |

### Deploy txs (twin)
| Step | Tx |
|---|---|
| deploy tETH | `0x0c6d7835db5eb2c55cb14c974e7df90814871a33129c886aa03e0b39ee3770d4` |
| deploy tUSD | `0x158efa360d392522217fed6f9e72c63a3bbabadec087e46322d2deb425edb534` |
| deploy twin OraclePool | `0xfc6643b2cf1d0d3fea7d8498214f166e253d73ce0be6ecc1ab90e1d0fa48eceb` |
| mint pool tETH | `0xb89e70bddff3a58777295d17ad366110db4fd1b0f754d24d5654bedd469b1fda` |
| mint pool tUSD | `0xcd7c862512d0dd8a4e335567058226e62ba30a7c3ea02a1cd15a45dfa79a6c6e` |
| deploy twin KairosVaultV3 | `0x9a0ecf0f7f114ce1f0fa7a6fe2a0b992f9a5678c4fcfe235d2a10fb5c514f7e5` |
| mint 10 tETH | `0x2df73f4df17b490f3c0b44690dfb6febf28ab46711350392f02824fb8d56398a` |
| mint tUSD | `0xc749438b81ef1e81c7f3475e1ebfb7442e999f6b42498708c8b27cdde38370db` |
| approve tETH | `0x91c6b975932b07142b5a2deaa3307540831eda23dc8ee44db16e361f4c186ddb` |
| approve tUSD | `0x7727ea5b9d6b2fcb57f574b8aa7276757b0b69a628f9ea224dce2c76235c2f56` |
| twin vault.deposit | `0x382409e550243472a61b6bdea434ccf48fc43da95f203a7b3a2e8c29eb7e489d` |
| proxy.depositTo(twin vault) | `0x75096ee2d3fd8181d7c123e72549aea7d23100c5eedc072ab6071b97742df2a6` |
| fund twin vault | `0x9adfcf6c49787bd3b04dc41ce768cc33bed4bccbe7663d6862843619c3a9154a` |
| deploy twin KairosReactiveV3 | `0x43226e6ccdb44fad41359975477590ce86a6e20e5e3cce63979cab9b707307bb` |

## Backtest on real Chainlink rounds (`docs/data/pilot-backtest.json`)
948 Base mainnet ETH/USD rounds, 2026-11-29T11:05:26.000Z to 2026-12-03T08:47:43.000Z ($1623.59 → $1568.50).
Start 10 ETH + equal USD; trade to target at the Chainlink price, 30 bps fee, max 25% of value per trade. AI = real Gemini call every 30 rounds, max 34 calls, cached; scorer cap +/-50% and step caps applied as on-chain; failed call keeps previous policy.
"rule" is the agent's deterministic proxy. the registry's fallback policy is band 50 / target 5000, identical to the fixed twin, so the fallback row equals fixed.

| Policy | Final value | vs hold (bps) | Rebalances | Fees | Avg drift from own target (bps) | Policy changes |
|---|---|---|---|---|---|---|
| fixed | $31,930.86 | 3.11 | 11 | $5.75 | 17 | 0 |
| fallback | $31,930.86 | 3.11 | 11 | $5.75 | 17 | 0 |
| rule | $31,841.9 | -24.76 | 32 | $68.82 | 15.4 | 31 |
| ai | $31,929.84 | 2.79 | 4 | $2.9 | 24.2 | 30 |

AI: 31 real Gemini calls, 1 failed (kept the previous policy), 30 decisions differed from the fixed policy.
Honest read: on this calm 4-day window the AI cut rebalances and fees roughly in half versus the fixed band, but ended 0.3 bps behind it on value and drifted further from its own target. The deterministic rule overtraded. Reproduce: `npx tsx scripts/pilot-backtest.ts` (cached AI answers in `docs/data/pilot-backtest-ai-cache.json`).

## Page
`web/app/pilot/` (built locally, not deployed). Data: `npx tsx scripts/pilot-snapshot.ts` → `web/public/pilot.json`.

## Honest limits
The LLM is off-chain and non-deterministic; the contract does not trust it. Bounds, the scorer cap, veto and fallback do the safety
work. The scorer weights are hand-set, not trained. The fallback policy equals the fixed twin's policy.
