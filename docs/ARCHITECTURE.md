# Architecture

## Contracts

| Contract | Chain | Role |
|---|---|---|
| `KairosReactive` | Reactive Lasna (5318007) | The allocator. Subscribes to the pair and the vault, mirrors holdings and the owner's target/band, runs the policy in `react()`, requests callbacks. `AbstractReactive`. |
| `RebalancingVault` | (abstract) | Shared vault core: ERC-20 shares, open deposit/withdraw, owner policy with bounds + `PolicyUpdated`, rebalance execution (live reserves, sizing, slippage, swap). |
| `KairosVault` | Base Sepolia (84532) | `RebalancingVault` + Reactive callback auth (`onlyServiceProvider` + `onlyCallbackSender`), `coverDebt()`. `AbstractCallback`. |
| `KeeperVault` | Base Sepolia | Baseline only: the same `RebalancingVault`, triggered by one allowlisted keeper EOA (`scripts/keeper.ts`), to measure Kairos against a keeper on the same runs. |
| `KairosSkewer` | Base Sepolia | Permissionless demo trigger: a real swap that swings the price ±8% around a fixed anchor, 10 s timestamp cooldown. |
| `KairosFaucet` | Base Sepolia | Public demo-token drip (1 kETH + 3,000 kUSD per address per hour) so anyone can try a deposit. |
| `DemoToken` ×2 | Base Sepolia | kETH / kUSD, 18 decimals, `MINTER_ROLE` (deployer, skewer, faucet). Testnet only. |
| `UniswapV2Factory` / `UniswapV2Pair` | Base Sepolia | Canonical v2-core, **unmodified**, compiled at its own `=0.5.16` pragma. No router: vaults and skewer transfer in, then call `pair.swap()` with exact 997/1000 math. |
| `KairosMath` | library | Weight math, exact `getAmountOut`, rebalance sizing by binary search. |

There is no official Uniswap V2 deployment on Base Sepolia (checked 15 Nov 2026), so Kairos deploys the canonical
v2-core factory itself. The pair is a real V2 pair emitting real `Sync` and `Swap` events.

## One loop, step by step

1. **Origin (Base).** A swap on the pair (for the demo, `KairosSkewer.skew()`) emits `Sync(reserve0, reserve1)`.
2. **React (Lasna).** The system contract calls `KairosReactive.react(LogRecord)`:
   - route on `contractAddress` + `topic0`; logs from other chains or contracts fall through (never revert: reverts are billed);
   - decode `(r0, r1)`, compute the vault's token0 value weight from the mirrored `bal0/bal1` at `r1/r0`;
   - gates, in order (each emits `PolicyDecision(originTx, code, weightBps)`):
     `paused` (4) → in band (0) → pending and younger than `pendingTimeoutSec` (1) → `lastRequestAt + cooldownSec`
     not reached (2) → estimated trade value below `minTradeValue` (3) → **request** (9);
   - on request: `pending = true`, `pendingSince = lastRequestAt = block.timestamp`, then
     `SYSTEM.requestCallbackV_1_0({chainId: 84532, recipient: vault, gasLimit: 600_000, payload})` where the payload is
     `rebalance(address(0), originTx, originBlock, r0, r1)`, and `RebalanceRequested` is emitted.
3. **Callback (Base).** The callback proxy calls `KairosVault.rebalance(reactive, originTx, originBlock, r0Seen, r1Seen)`:
   - `onlyServiceProvider` (sender is the proxy) **and** `onlyCallbackSender(reactive)` (injected address is ours);
   - emits `CallbackReceived` with the reserves the reactive contract saw (audit trail only);
   - skips without reverting on: paused, cooldown (timestamp), in band at **live** reserves, dust, slippage;
   - sizes with `KairosMath.solveRebalance`, caps at `maxTradeBps` of vault value, sets
     `minOut = spotOut × (1 − maxSlippageBps)`, transfers in and calls `pair.swap`;
   - emits `Rebalanced(originTx, …, weightBefore, weightAfter, timestamp)` then `Holdings(bal0, bal1)`.
4. **Close the loop (Lasna).** `Holdings` updates the mirror and clears `pending`; `RebalanceSkipped` clears `pending`.

The origin tx hash travels the whole way (`LogRecord.txHash` → payload → `Rebalanced.originTx`, indexed), so any one
hash finds the other two. The site and the e2e runner rely on exactly this.

## Shares: anyone can deposit and withdraw

Shares (`kVS`, ERC-20) are minted **pro rata to the vault's current token balances**: a depositor offers up to
(max0, max1), the binding token decides the share count, and only the in-ratio amounts are pulled (rounded up in the
vault's favour). Withdrawals burn shares for the pro-rata balances (rounded down) and are never paused. Because no
price is read, manipulating the pool cannot mint extra shares; the first deposit burns `MINIMUM_SHARES` to `0xdEaD`
so the share price cannot be inflated from a dust supply. Deposits and withdrawals emit `Holdings`, so the Lasna
mirror stays exact, and a proportional deposit leaves the weight unchanged. A fuzz test checks a deposit followed by
a withdrawal never returns more than was put in.

## Owner policy, mirrored to Lasna

The vault is the source of truth for the target weight and the drift band. The owner calls `setTargetAndBand`
(or `setPolicy`), bounded on-chain (target 10–90%, band ±0.5–10 pp, slippage ≤ 3%, trade ≤ 50% of value, cooldown ≤ 1 h);
the vault emits `PolicyUpdated`. KairosReactive subscribes to that event and copies target and band inside `react()`
(rejecting anything outside its own bounds), so one transaction on Base re-targets the allocator on Lasna. The
reactive-only gates (cooldown, pending timeout, dust) have their own owner setter, `setGates`. The site shows both
chains' view and says when Lasna is still catching up.

## Keeper baseline

`KeeperVault` runs the identical `RebalancingVault` code with one allowlisted keeper address as its trigger.
`scripts/keeper.ts` polls the vault's weight every 200 ms (one Base block) and sends `rebalance()` with cached nonce,
fees and gas limit. `scripts/bench.ts` sends one market move per run and records both vaults' responses, so every
comparison row in LATENCY.md is from the same swap.

## Feedback-loop guard

The vault's own swap emits a pair `Sync` **before** its `Holdings`. When that Sync reaches `react()`, the mirror still
holds pre-trade balances while the price is post-trade, which could look out of band. Two guards stop a second
request: `pending` is still set (it only clears on `Holdings`/`RebalanceSkipped`), and the Lasna-timestamp cooldown.
`test_feedbackOrdering_syncBeforeHoldings_noSecondRequest` delivers exactly that ordering 5 s later (past the cooldown)
and asserts no second request; on the anvil forks the same Sync costs 42k gas and requests nothing.

## Sizing

Selling `x` of the overweight token moves both the vault's holdings and the pair's price. The post-trade weight,
priced at the **post-trade** spot, is monotone in `x`, so `solveRebalance` binary-searches `x ∈ [0, balance]` for at
most 48 iterations and stops just short of the target. The fuzz test checks that, over random reserves, holdings and
targets, the result lands within 1 bp of target (or, if capped, never moves away from it). Gas: ~200–260k for the
whole callback.

## Why these numbers

| Parameter | Value | Why |
|---|---|---|
| Pool | 1,000 kETH / 3,000,000 kUSD | deep enough that a rebalance's own impact is ~0.06% |
| Vault | 10 kETH + 30,000 kUSD (50/50) | the skewer's ±8% swing moves the weight 1.9–4 pp, always outside ±1.5 pp |
| Band | ±150 bps | small enough that every demo skew triggers a rebalance |
| Vault slippage cap | 100 bps | fee (30 bps) + impact fits easily |
| Cooldowns | vault 3 s, reactive 3 s, skewer 10 s | the skewer's cooldown dominates; the others are guards |
| Pending timeout | 20 s | a callback normally lands in seconds; after 20 s a lost one no longer blocks |
| Callback gas limit | 600,000 | measured ~258k + the proxy's 80k `_extraGas` + 50k `_maxChargeGas`, with headroom (billing is on gas used) |

## Off-chain pieces

- `scripts/deploy.ts`: idempotent orchestration with viem from forge artifacts. Precomputes the reactive address from
  the deployer's Lasna nonce, deploys the vault with it as the immutable callback sender, then deploys the reactive
  contract with that exact nonce and aborts if the address differs.
- `scripts/e2e.ts`: the latency runner (method in `LATENCY.md`).
- `web/api/*`: `state` (aggregated reads + loop reconstruction + band replay), `skew` (guest relayer), `run` (per-leg
  status). The public Base RPC caps `eth_getLogs` at 200 blocks, so logs are read from `base-sepolia-rpc.publicnode.com`
  (5k-block ranges) and loops are found from Lasna `RebalanceRequested` logs.
- `scripts/sim-network.ts`: local stand-in for the Reactive Network between two anvil forks; it calls `react()` as
  the real Lasna system contract and replays the system's own callback-request event through the real proxy address.
