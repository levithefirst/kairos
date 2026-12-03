/**
 * Records Kairos v3 live loops. No keeper and no key: it only READS chain data.
 *
 * A loop is: Chainlink AnswerUpdated on Base Sepolia (origin tx) → KairosReactiveV3.react() on Lasna emits
 * RebalanceRequested (Lasna tx) → callback proxy delivers KairosVaultV3.rebalance() on Base (callback tx).
 * The three are joined by originTx, which the reactive contract copies from the log and the vault echoes in
 * CallbackReceived / Rebalanced / RebalanceSkipped.
 *
 * Usage: npx tsx scripts/v3-loops.ts [--want 10] [--watch]
 *   --watch keeps polling until `want` executed rebalances exist since the vault was deployed.
 * Writes docs/data/v3-loops.json and web/public/v3.json. Percentiles are nearest-rank.
 */
import { parseAbiItem, type Address, type Hex, type Log } from "viem";
import { writeJson } from "./lib/env.js";
import { loadV3, v3Reader, V3_POLICY } from "./lib/v3.js";

const args = process.argv.slice(2);
const want = Number(args[args.indexOf("--want") + 1] || 10) || 10;
const watch = args.includes("--watch");

const ev = {
  received: parseAbiItem("event CallbackReceived(bytes32 indexed originTx, uint256 originBlock, int256 answerSeen, uint256 updatedAtSeen)"),
  rebalanced: parseAbiItem(
    "event Rebalanced(bytes32 indexed originTx, uint256 originBlock, bool soldEth, uint256 amountIn, uint256 amountOut, uint256 weightBeforeBps, uint256 weightAfterBps, int256 price, uint256 timestamp)",
  ),
  skipped: parseAbiItem("event RebalanceSkipped(bytes32 indexed originTx, string reason)"),
  requested: parseAbiItem("event RebalanceRequested(bytes32 indexed originTx, uint256 originBlock, uint256 weightBps, int256 answer, uint256 lasnaTimestamp)"),
  answer: parseAbiItem("event AnswerUpdated(int256 indexed current, uint256 indexed roundId, uint256 updatedAt)"),
};

const { base, baseLogs, lasna } = v3Reader();
const st = loadV3();
if (!st.vault || !st.reactive || !st.aggregator) throw new Error("deployments/v3.json has no v3 deployment yet: run scripts/v3-deploy.ts");

/** Nearest-rank percentile: the value at rank ceil(p/100 · n) of the sorted list. */
export function nearestRank(values: number[], p: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.max(1, Math.ceil((p / 100) * s.length)) - 1];
}

async function logsChunked<T>(from: bigint, to: bigint, fetch: (a: bigint, b: bigint) => Promise<T[]>, step = 4000n): Promise<T[]> {
  const out: T[] = [];
  for (let a = from; a <= to; a += step) out.push(...(await fetch(a, a + step - 1n > to ? to : a + step - 1n)));
  return out;
}

const blockTs = new Map<string, number>();
async function ts(chain: "base" | "lasna", n: bigint) {
  const k = chain + n;
  if (!blockTs.has(k)) blockTs.set(k, Number((await (chain === "base" ? base : lasna).getBlock({ blockNumber: n })).timestamp));
  return blockTs.get(k)!;
}

async function collect() {
  const baseHead = await baseLogs.getBlockNumber();
  const lasnaHead = await lasna.getBlockNumber();
  const from = BigInt(st.baseDeployBlock!);
  const vault = st.vault as Address;

  const [received, rebalanced, skipped] = await Promise.all([
    logsChunked(from, baseHead, (a, b) => baseLogs.getLogs({ address: vault, event: ev.received, fromBlock: a, toBlock: b })),
    logsChunked(from, baseHead, (a, b) => baseLogs.getLogs({ address: vault, event: ev.rebalanced, fromBlock: a, toBlock: b })),
    logsChunked(from, baseHead, (a, b) => baseLogs.getLogs({ address: vault, event: ev.skipped, fromBlock: a, toBlock: b })),
  ]);
  const requested = await logsChunked(BigInt(st.lasnaDeployBlock!), lasnaHead, (a, b) =>
    lasna.getLogs({ address: st.reactive as Address, event: ev.requested, fromBlock: a, toBlock: b }), 50_000n);
  const answers = await logsChunked(from, baseHead, (a, b) => baseLogs.getLogs({ address: st.aggregator as Address, event: ev.answer, fromBlock: a, toBlock: b }));

  const byOrigin = <L extends Log & { args: { originTx?: Hex } }>(ls: L[]) => new Map(ls.map((l) => [l.args.originTx!.toLowerCase(), l]));
  const req = byOrigin(requested as any);
  const reb = byOrigin(rebalanced as any);
  const skp = byOrigin(skipped as any);

  const loops = [];
  for (const r of received) {
    const o = r.args.originTx!.toLowerCase();
    const q = req.get(o) as any;
    const rb = reb.get(o) as any;
    const sk = skp.get(o) as any;
    const originBlock = r.args.originBlock!;
    const [tOrigin, tCallback, tLasna] = await Promise.all([
      ts("base", originBlock),
      ts("base", r.blockNumber!),
      q ? ts("lasna", q.blockNumber) : Promise.resolve(null),
    ]);
    loops.push({
      originTx: o,
      originBlock: Number(originBlock),
      chainlinkAnswer: Number(r.args.answerSeen!) / 1e8,
      lasnaTx: q?.transactionHash ?? null,
      lasnaBlock: q ? Number(q.blockNumber) : null,
      callbackTx: r.transactionHash,
      callbackBlock: Number(r.blockNumber),
      outcome: rb ? "rebalanced" : sk ? `skipped:${sk.args.reason}` : "unknown",
      soldEth: rb ? rb.args.soldEth : null,
      weightBeforeBps: rb ? Number(rb.args.weightBeforeBps) : null,
      weightAfterBps: rb ? Number(rb.args.weightAfterBps) : null,
      price: rb ? Number(rb.args.price) / 1e8 : null,
      originTs: tOrigin,
      lasnaTs: tLasna,
      callbackTs: tCallback,
      originToLasnaSec: tLasna !== null ? tLasna - tOrigin : null,
      lasnaToCallbackSec: tLasna !== null ? tCallback - tLasna : null,
      totalSec: tCallback - tOrigin,
      baseBlocks: Number(r.blockNumber! - originBlock),
    });
  }
  loops.sort((a, b) => a.callbackBlock - b.callbackBlock);
  const done = loops.filter((l) => l.outcome === "rebalanced");
  const totals = done.map((l) => l.totalSec);
  const blocks = done.map((l) => l.baseBlocks);
  const latest = await base.readContract({
    address: st.feed as Address,
    abi: [parseAbiItem("function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)")],
    functionName: "latestRoundData",
  });

  return {
    generatedAt: new Date().toISOString(),
    method:
      "Each loop joins three transactions by originTx: the Chainlink AnswerUpdated tx on Base Sepolia, the KairosReactiveV3 react() tx on Lasna that emitted RebalanceRequested, and the callback tx on Base that ran KairosVaultV3.rebalance(). Times are block timestamps (1 s resolution on both chains). Percentiles are nearest-rank over executed rebalances.",
    contracts: {
      chainlinkProxy: st.feed,
      chainlinkAggregator: st.aggregator,
      vault: st.vault,
      reactive: st.reactive,
      pool: st.pool,
      k3ETH: st.k3ETH,
      k3USD: st.k3USD,
    },
    policy: V3_POLICY,
    chainlinkUpdatesSeen: answers.length,
    callbacks: loops.length,
    executed: done.length,
    skipped: loops.filter((l) => l.outcome.startsWith("skipped")).length,
    stats: {
      totalSec: { p50: nearestRank(totals, 50), p95: nearestRank(totals, 95), min: totals.length ? Math.min(...totals) : null, max: totals.length ? Math.max(...totals) : null },
      baseBlocks: { p50: nearestRank(blocks, 50), p95: nearestRank(blocks, 95) },
      originToLasnaSec: { p50: nearestRank(done.flatMap((l) => (l.originToLasnaSec ?? []) as number[]), 50), p95: nearestRank(done.flatMap((l) => (l.originToLasnaSec ?? []) as number[]), 95) },
      lasnaToCallbackSec: { p50: nearestRank(done.flatMap((l) => (l.lasnaToCallbackSec ?? []) as number[]), 50), p95: nearestRank(done.flatMap((l) => (l.lasnaToCallbackSec ?? []) as number[]), 95) },
    },
    oracle: { answer: Number(latest[1]) / 1e8, roundId: latest[0].toString(), updatedAt: Number(latest[3]) },
    loops,
  };
}

async function main() {
  for (;;) {
    const r = await collect();
    writeJson("docs/data/v3-loops.json", r);
    writeJson("web/public/v3.json", r);
    console.log(`${r.generatedAt}  callbacks ${r.callbacks}  executed ${r.executed}/${want}  chainlink updates ${r.chainlinkUpdatesSeen}  p50 ${r.stats.totalSec.p50}s p95 ${r.stats.totalSec.p95}s`);
    if (!watch || r.executed >= want) break;
    await new Promise((res) => setTimeout(res, 60_000));
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
