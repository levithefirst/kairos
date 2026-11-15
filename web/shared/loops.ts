import type { Hex, PublicClient, Address } from "viem";
import { reactiveAbi, vaultAbi, skewerAbi, DECISION_LABEL } from "./abi.js";

export type Deployments = {
  baseSepolia: {
    chainId: number;
    kETH: Address;
    kUSD: Address;
    factory: Address;
    pair: Address;
    vault: Address;
    skewer: Address;
    ethIsToken0: boolean;
    deployBlock: number;
  };
  lasna: { chainId: number; reactive: Address; deployBlock: number; system?: Address };
  callbackProxy: Address;
  deployer: Address;
  relayer?: Address;
};

export type Leg = { tx: Hex; block: number; timestamp: number } | null;

export type LoopStatus = {
  originTx: Hex;
  origin: Leg;
  react: (NonNullable<Leg> & { code: number; decision: string; weightBps: number }) | null;
  callback:
    | (NonNullable<Leg> & {
        kind: "rebalanced" | "skipped";
        reason?: string;
        sold0?: boolean;
        amountIn?: string;
        amountOut?: string;
        weightBeforeBps?: number;
        weightAfterBps?: number;
      })
    | null;
  /** Block-timestamp deltas in seconds (Base timestamps have 1 s resolution). */
  tsDelta?: { originToReact?: number; reactToCallback?: number; full?: number };
  /** Base block-count delta between origin and callback (≈ 200 ms per block). */
  baseBlocks?: number;
  done: boolean;
};

/** eth_getLogs in chunks no wider than `maxRange` blocks (sepolia.base.org caps at 200). */
export async function getLogsChunked<T>(
  fetcher: (from: bigint, to: bigint) => Promise<T[]>,
  from: bigint,
  to: bigint,
  maxRange: bigint,
): Promise<T[]> {
  const out: T[] = [];
  for (let a = from; a <= to; a += maxRange) {
    const b = a + maxRange - 1n > to ? to : a + maxRange - 1n;
    out.push(...(await fetcher(a, b)));
  }
  return out;
}

const blockTsCache = new Map<string, number>();
async function blockTs(client: PublicClient, n: bigint): Promise<number> {
  const k = `${client.chain?.id}:${n}`;
  const hit = blockTsCache.get(k);
  if (hit !== undefined) return hit;
  const b = await client.getBlock({ blockNumber: n });
  const ts = Number(b.timestamp);
  blockTsCache.set(k, ts);
  return ts;
}

export type Clients = {
  base: PublicClient; // tx reads
  baseLogs: PublicClient; // log reads (wider range RPC)
  baseLogsMaxRange: bigint;
  lasna: PublicClient;
};

/** Lasna leg: the PolicyDecision (and RebalanceRequested, if any) emitted for this origin tx. */
export async function findReact(c: Clients, d: Deployments, originTx: Hex, lasnaFrom: bigint) {
  const latest = await c.lasna.getBlockNumber();
  const from = lasnaFrom > latest ? latest : lasnaFrom;
  const logs = await c.lasna.getContractEvents({
    address: d.lasna.reactive,
    abi: reactiveAbi,
    eventName: "PolicyDecision",
    args: { originTx },
    fromBlock: from,
    toBlock: latest,
  });
  if (logs.length === 0) return null;
  const l = logs[0];
  const ts = await blockTs(c.lasna, l.blockNumber!);
  const code = Number(l.args.code);
  return {
    tx: l.transactionHash!,
    block: Number(l.blockNumber),
    timestamp: ts,
    code,
    decision: DECISION_LABEL[code] ?? `code ${code}`,
    weightBps: Number(l.args.weightBps),
  };
}

/** Base leg: Rebalanced or RebalanceSkipped carrying this origin tx. */
export async function findCallback(c: Clients, d: Deployments, originTx: Hex, baseFrom: bigint) {
  const latest = await c.baseLogs.getBlockNumber();
  if (baseFrom > latest) return null;
  const to = baseFrom + 600n < latest ? baseFrom + 600n : latest; // a callback lands within seconds
  const fetch = (a: bigint, b: bigint) =>
    c.baseLogs.getLogs({
      address: d.baseSepolia.vault,
      events: vaultAbi.filter(
        (x) => x.type === "event" && (x.name === "Rebalanced" || x.name === "RebalanceSkipped"),
      ) as never,
      args: { originTx } as never,
      fromBlock: a,
      toBlock: b,
    });
  const logs = (await getLogsChunked(fetch, baseFrom, to, c.baseLogsMaxRange)) as any[];
  if (logs.length === 0) return null;
  const l = logs[0];
  const ts = await blockTs(c.baseLogs, l.blockNumber);
  const base = { tx: l.transactionHash as Hex, block: Number(l.blockNumber), timestamp: ts };
  if (l.eventName === "Rebalanced") {
    return {
      ...base,
      kind: "rebalanced" as const,
      sold0: l.args.sold0 as boolean,
      amountIn: String(l.args.amountIn),
      amountOut: String(l.args.amountOut),
      weightBeforeBps: Number(l.args.weightBeforeBps),
      weightAfterBps: Number(l.args.weightAfterBps),
    };
  }
  return { ...base, kind: "skipped" as const, reason: l.args.reason as string };
}

/** Status of all three legs of one loop, identified by the origin (skew) tx hash. */
export async function loopStatus(
  c: Clients,
  d: Deployments,
  originTx: Hex,
  hint?: { lasnaFrom?: bigint },
): Promise<LoopStatus> {
  const s: LoopStatus = { originTx, origin: null, react: null, callback: null, done: false };
  const receipt = await c.base.getTransactionReceipt({ hash: originTx }).catch(() => null);
  if (!receipt) return s;
  s.origin = {
    tx: originTx,
    block: Number(receipt.blockNumber),
    timestamp: await blockTs(c.base, receipt.blockNumber),
  };
  // Lasna blocks are ~1 s; search from a little before the origin time.
  let lasnaFrom = hint?.lasnaFrom;
  if (lasnaFrom === undefined) {
    const lb = await c.lasna.getBlock();
    const back = BigInt(Math.max(0, Number(lb.timestamp) - s.origin.timestamp + 30));
    lasnaFrom = lb.number - back > 0n ? lb.number - back : 0n;
  }
  s.react = await findReact(c, d, originTx, lasnaFrom);
  if (!s.react) return s;
  s.callback = await findCallback(c, d, originTx, receipt.blockNumber);
  if (s.react.code !== 9) s.done = true; // no callback requested by policy
  if (s.callback) {
    s.done = true;
    s.tsDelta = {
      originToReact: s.react.timestamp - s.origin.timestamp,
      reactToCallback: s.callback.timestamp - s.react.timestamp,
      full: s.callback.timestamp - s.origin.timestamp,
    };
    s.baseBlocks = s.callback.block - s.origin.block;
  }
  return s;
}

/** Most recent completed loops, reconstructed from Lasna RebalanceRequested logs (≤ 9,000-block window). */
export async function recentLoops(c: Clients, d: Deployments, n: number, cache?: Map<string, LoopStatus>) {
  const latest = await c.lasna.getBlockNumber();
  const floor = BigInt(d.lasna.deployBlock);
  const from = latest - 9_000n > floor ? latest - 9_000n : floor;
  const reqs = await c.lasna.getContractEvents({
    address: d.lasna.reactive,
    abi: reactiveAbi,
    eventName: "RebalanceRequested",
    fromBlock: from,
    toBlock: latest,
  });
  const picked = reqs.slice(-n).reverse();
  // Independent per loop: resolve in parallel (cached loops cost nothing).
  const out = await Promise.all(
    picked.map(async (r) => {
      const key = r.args.originTx!;
      const hit = cache?.get(key);
      if (hit?.done) return hit;
      const s = await loopStatus(c, d, key, { lasnaFrom: r.blockNumber! - 5n });
      if (s.done) cache?.set(key, s);
      return s;
    }),
  );
  return out;
}

export { skewerAbi };
