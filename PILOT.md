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
See `deployments/pilot.json`.

## Honest limits
The LLM is off-chain and non-deterministic; the contract does not trust it. Bounds, the scorer cap, veto and fallback do the safety
work. The scorer weights are hand-set, not trained.
