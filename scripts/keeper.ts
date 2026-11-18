/**
 * KEEPER-BOT BASELINE. The way vault rebalancing is triggered today, for comparison with Kairos: an off-chain bot
 * polls the chain and, when the vault is out of band, sends KeeperVault.rebalance() from an allowlisted EOA.
 *
 * Deliberately optimistic, so the comparison does not flatter Kairos:
 *  - polls every POLL_MS (default 200 ms = one Base Sepolia block) with a single eth_call batch;
 *  - nonce, fees and gas limit are cached (no estimateGas round trip before sending);
 *  - runs on the same machine and RPC as the measuring client (scripts/bench.ts).
 * It applies the same policy as the vault (target, band, cooldown) read from the contract.
 *
 * Usage: npx tsx scripts/keeper.ts            (key: .secrets/keeper.env, gitignored)
 *        KEEPER_POLL_MS=200 npx tsx scripts/keeper.ts
 */
import { createPublicClient, createWalletClient, http, type Address, type Hex } from "viem";
import { writeFileSync, appendFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { env, keeperAccount, loadDeployments, ROOT } from "./lib/env.js";
import { keeperVaultAbi } from "../web/shared/abi.js";
import { baseSepolia } from "../web/shared/chains.js";

const POLL_MS = Number(process.env.KEEPER_POLL_MS || "200");
const GAS_LIMIT = 500_000n;
const d = loadDeployments();
const kv = d.baseSepolia.keeperVault as Address | undefined;
if (!kv) throw new Error("no keeperVault in deployments: run npm run deploy with KEEPER_ADDRESS set");

const account = keeperAccount();
const pub = createPublicClient({ chain: baseSepolia, transport: http(env.baseRpc, { retryCount: 1, batch: true }) });
const wallet = createWalletClient({ account, chain: baseSepolia, transport: http(env.baseRpc, { retryCount: 1 }) });
const STATE_DIR = resolve(ROOT, "scripts/.cache");
mkdirSync(STATE_DIR, { recursive: true });
const HEARTBEAT = resolve(STATE_DIR, "keeper-heartbeat.json");
const LOG = resolve(STATE_DIR, "keeper-sends.jsonl");

let nonce = await pub.getTransactionCount({ address: account.address, blockTag: "pending" });
let fees = await pub.estimateFeesPerGas();
setInterval(async () => {
  try {
    fees = await pub.estimateFeesPerGas();
  } catch {}
}, 10_000);

const [target, band, , , cooldown] = (await pub.readContract({ address: kv, abi: keeperVaultAbi, functionName: "policy" })) as readonly [number, number, number, number, number];
console.log(`keeper ${account.address} watching ${kv} every ${POLL_MS} ms (target ${target} ± ${band} bps, cooldown ${cooldown} s)`);

let busy = false;
let polls = 0;
async function tick() {
  if (busy) return;
  busy = true;
  try {
    polls++;
    const [w, last, block] = await Promise.all([
      pub.readContract({ address: kv!, abi: keeperVaultAbi, functionName: "currentWeightBps" }) as Promise<bigint>,
      pub.readContract({ address: kv!, abi: keeperVaultAbi, functionName: "lastRebalanceAt" }) as Promise<bigint>,
      pub.getBlock(),
    ]);
    if (polls % 25 === 0) writeFileSync(HEARTBEAT, JSON.stringify({ at: Date.now(), block: Number(block.number), weightBps: Number(w) }));
    const drift = Number(w) > target ? Number(w) - target : target - Number(w);
    const cooled = Number(block.timestamp) >= Number(last) + cooldown;
    if (drift > band && cooled) {
      const sentAt = Date.now();
      const hash: Hex = await wallet.sendTransaction({
        to: kv!,
        data: (await import("viem")).encodeFunctionData({ abi: keeperVaultAbi, functionName: "rebalance", args: [block.number] }),
        gas: GAS_LIMIT,
        nonce,
        maxFeePerGas: fees.maxFeePerGas! * 2n,
        maxPriorityFeePerGas: fees.maxPriorityFeePerGas!,
      });
      nonce++;
      appendFileSync(LOG, JSON.stringify({ sentAt, observedBlock: Number(block.number), weightBps: Number(w), hash }) + "\n");
      console.log(`${new Date(sentAt).toISOString()} out of band (${w} bps) at block ${block.number} → ${hash}`);
      await pub.waitForTransactionReceipt({ hash, pollingInterval: 100 });
    }
  } catch (e: any) {
    console.error("keeper tick error:", e.shortMessage || e.message);
    try {
      nonce = await pub.getTransactionCount({ address: account.address, blockTag: "pending" });
    } catch {}
  } finally {
    busy = false;
  }
}
setInterval(tick, POLL_MS);
