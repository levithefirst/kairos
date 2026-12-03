/**
 * Read-only loop recorder for the mainnet mirror (no key). For every rebalance the reactive contract requested on
 * Reactive mainnet, records the origin Sync tx (pair), the Reactive tx, and the callback tx that executed it,
 * with timings, into docs/data/mainnet-loops.json.   npx tsx scripts/mainnet-loops.ts [--watch] [--chain base]
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, http, parseAbiItem, type Address } from "viem";
import { base, arbitrum } from "viem/chains";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const chainName = process.argv.includes("--chain") ? process.argv[process.argv.indexOf("--chain") + 1] : "base";
const st = JSON.parse(readFileSync(resolve(ROOT, `docs/data/mainnet-state.${chainName}.json`), "utf8"));
const CH = chainName === "base"
  ? { chain: base, rpc: process.env.MAINNET_LOGS_RPC || "https://base-rpc.publicnode.com", explorer: "https://basescan.org", range: 9000n }
  : { chain: arbitrum, rpc: process.env.MAINNET_LOGS_RPC || "https://arb1.arbitrum.io/rpc", explorer: "https://arbiscan.io", range: 50000n };
const dest = createPublicClient({ chain: CH.chain, transport: http(CH.rpc, { retryCount: 4 }) });
const react = createPublicClient({ transport: http("https://mainnet-rpc.rnk.dev/", { retryCount: 4 }) });
const OUT = resolve(ROOT, "docs/data/mainnet-loops.json");

const REQ = parseAbiItem("event RebalanceRequested(bytes32 indexed originTx, uint256 originBlock, uint256 weightBps, uint256 lasnaTimestamp)");
const DONE = parseAbiItem("event Rebalanced(bytes32 indexed originTx, uint256 originBlock, bool sold0, uint256 amountIn, uint256 amountOut, uint256 weightBeforeBps, uint256 weightAfterBps, uint256 timestamp)");
const SKIP = parseAbiItem("event RebalanceSkipped(bytes32 indexed originTx, string reason)");

async function logsChunked(client: any, address: Address, event: any, from: bigint, step: bigint) {
  const to = await client.getBlockNumber();
  const out: any[] = [];
  for (let s = from; s <= to; s += step) {
    const e = s + step - 1n > to ? to : s + step - 1n;
    out.push(...(await client.getLogs({ address, event, fromBlock: s, toBlock: e })));
  }
  return out;
}
const tsCache = new Map<string, number>();
async function ts(client: any, bn: bigint, key: string) {
  const k = key + bn;
  if (!tsCache.has(k)) tsCache.set(k, Number((await client.getBlock({ blockNumber: bn })).timestamp));
  return tsCache.get(k)!;
}

async function once() {
  const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { loops: {} };
  const [reqs, dones, skips] = await Promise.all([
    logsChunked(react, st.reactive, REQ, BigInt(st.reactiveBlock), 50000n),
    logsChunked(dest, st.vault, DONE, BigInt(st.vaultBlock), CH.range),
    logsChunked(dest, st.vault, SKIP, BigInt(st.vaultBlock), CH.range),
  ]);
  const loops: any[] = [];
  for (const r of reqs) {
    const origin = r.args.originTx as string;
    const d = dones.find((x) => x.args.originTx === origin);
    const s = skips.find((x) => x.args.originTx === origin);
    const originBlock = BigInt(r.args.originBlock);
    const tOrigin = await ts(dest, originBlock, "d");
    const tReact = Number(r.args.lasnaTimestamp);
    const tCb = d ? await ts(dest, d.blockNumber, "d") : s ? await ts(dest, s.blockNumber, "d") : null;
    loops.push({
      chain: chainName, originTx: origin, originBlock: Number(originBlock), originTime: new Date(tOrigin * 1000).toISOString(),
      originUrl: `${CH.explorer}/tx/${origin}`,
      reactiveTx: r.transactionHash, reactiveUrl: `https://reactscan.net/tx/${r.transactionHash}`, weightSeenBps: Number(r.args.weightBps),
      callbackTx: d?.transactionHash ?? s?.transactionHash ?? null,
      callbackUrl: d || s ? `${CH.explorer}/tx/${(d ?? s)!.transactionHash}` : null,
      outcome: d ? "rebalanced" : s ? `skipped:${s.args.reason}` : "pending",
      weightBeforeBps: d ? Number(d.args.weightBeforeBps) : null, weightAfterBps: d ? Number(d.args.weightAfterBps) : null,
      sold: d ? (d.args.sold0 ? "token0" : "token1") : null, amountIn: d ? d.args.amountIn.toString() : null, amountOut: d ? d.args.amountOut.toString() : null,
      originToReactiveSec: tReact - tOrigin, originToCallbackSec: tCb === null ? null : tCb - tOrigin,
    });
  }
  prev.loops = prev.loops || {};
  prev.loops[chainName] = loops;
  prev.updatedAt = new Date().toISOString();
  prev.contracts = prev.contracts || {};
  prev.contracts[chainName] = { vault: st.vault, reactive: st.reactive };
  writeFileSync(OUT, JSON.stringify(prev, null, 2) + "\n");
  const ok = loops.filter((l) => l.outcome === "rebalanced");
  const lat = ok.map((l) => l.originToCallbackSec).sort((a, b) => a - b);
  const nr = (p: number) => (lat.length ? lat[Math.max(0, Math.ceil(p * lat.length) - 1)] : null);
  console.log(`${new Date().toISOString()} [${chainName}] requests ${reqs.length}, rebalanced ${ok.length}, skipped ${skips.length}, p50 ${nr(0.5)} s, p95 ${nr(0.95)} s`);
}

if (process.argv.includes("--watch")) {
  for (;;) { try { await once(); } catch (e: any) { console.error("pass failed:", e.shortMessage || e.message); } await new Promise((r) => setTimeout(r, 120_000)); }
} else await once();
