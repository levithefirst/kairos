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
    faucet?: Address;
    keeperVault?: Address;
  };
  lasna: { chainId: number; reactive: Address; deployBlock: number; system?: Address };
  callbackProxy: Address;
  deployer: Address;
  relayer?: Address;
  keeper?: Address;
  version?: number;
  /** v1 contracts (retired 18 Nov 2026); older recorded runs link to these. */
  previous?: { vault: Address; reactive: Address; lasnaDeployBlock?: number; baseDeployBlock?: number };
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
  /** Lasna block the react search started from (clients pass it back as a hint). */
  lasnaFrom?: number;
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
export async function findReact(c: Clients, d: Deployments, originTx: Hex, lasnaFrom: bigint, live = false) {
  // Live polls cover a few blocks: query up to the "latest" tag and skip the head lookup.
  let from = lasnaFrom;
  if (!live) {
    const latest = await c.lasna.getBlockNumber();
    if (from > latest) from = latest;
  }
  const logs = await c.lasna.getContractEvents({
    address: d.lasna.reactive,
    abi: reactiveAbi,
    eventName: "PolicyDecision",
    args: { originTx },
    fromBlock: from,
    toBlock: "latest",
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

/** How far after the origin block to look for a late callback: 60,000 Base blocks × 200 ms ≈ 3.3 h. */
const CALLBACK_SEARCH_BLOCKS = 60_000n;
/** originTx → next Base block to scan (per server instance). */
const searchedTo = new Map<string, bigint>();

/** Base leg: Rebalanced or RebalanceSkipped carrying this origin tx. */
export async function findCallback(c: Clients, d: Deployments, originTx: Hex, baseFrom: bigint, live = false) {
  const events = vaultAbi.filter(
    (x) => x.type === "event" && (x.name === "Rebalanced" || x.name === "RebalanceSkipped"),
  ) as never;
  let logs: any[];
  if (live) {
    // A live loop's callback is seconds after the origin block: one query up to "latest".
    logs = (await c.baseLogs.getLogs({ address: d.baseSepolia.vault, events, args: { originTx } as never, fromBlock: baseFrom, toBlock: "latest" })) as any[];
  } else {
    // Usually a callback lands within seconds, but a stalled relay can deliver it an hour or more late (19 Nov:
    // 70 min). Search up to the head, at most CALLBACK_SEARCH_BLOCKS after the origin, and remember how far we
    // got so repeated polls only scan new blocks.
    const latest = await c.baseLogs.getBlockNumber();
    const key = originTx.toLowerCase();
    const start = searchedTo.get(key) ?? baseFrom;
    const cap = baseFrom + CALLBACK_SEARCH_BLOCKS;
    const to = latest < cap ? latest : cap;
    if (start > to) return null;
    logs = (await getLogsChunked(fetch, start, to, c.baseLogsMaxRange)) as any[];
    if (logs.length === 0) {
      if (searchedTo.size > 500) searchedTo.clear();
      searchedTo.set(key, to + 1n);
    }
  }
  return toCallback(c, logs);

  function fetch(a: bigint, b: bigint) {
    return c.baseLogs.getLogs({ address: d.baseSepolia.vault, events, args: { originTx } as never, fromBlock: a, toBlock: b });
  }
}

async function toCallback(c: Clients, logs: any[]) {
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

/**
 * Status of all three legs of one loop, identified by the origin (skew) tx hash.
 * Live polling passes back what it already knows (`originBlock`, `lasnaFrom`) and sets `live`, so a poll is
 * at most three parallel round trips instead of a chain of seven.
 */
export async function loopStatus(
  c: Clients,
  d: Deployments,
  originTx: Hex,
  hint?: { lasnaFrom?: bigint; originBlock?: bigint; live?: boolean },
): Promise<LoopStatus> {
  const s: LoopStatus = { originTx, origin: null, react: null, callback: null, done: false };
  let originBlock = hint?.originBlock;
  if (originBlock === undefined) {
    const receipt = await c.base.getTransactionReceipt({ hash: originTx }).catch(() => null);
    if (!receipt) return s;
    originBlock = receipt.blockNumber;
  }
  const live = !!hint?.live;
  // Lasna blocks are ~1 s; without a hint, search from a little before the origin time.
  const lasnaFromP =
    hint?.lasnaFrom !== undefined
      ? Promise.resolve(hint.lasnaFrom)
      : Promise.all([blockTs(c.base, originBlock), c.lasna.getBlock()]).then(([ots, lb]) => {
          const back = BigInt(Math.max(0, Number(lb.timestamp) - ots + 30));
          return lb.number - back > 0n ? lb.number - back : 0n;
        });
  const [originTs, react, callback] = await Promise.all([
    blockTs(c.base, originBlock),
    lasnaFromP.then((lf) => findReact(c, d, originTx, lf, live)),
    findCallback(c, d, originTx, originBlock, live),
  ]);
  s.origin = { tx: originTx, block: Number(originBlock), timestamp: originTs };
  s.lasnaFrom = Number(await lasnaFromP);
  s.react = react;
  if (!react) return s; // a callback cannot precede its request
  s.callback = callback;
  if (react.code !== 9) s.done = true; // no callback requested by policy
  if (callback) {
    s.done = true;
    s.tsDelta = {
      originToReact: react.timestamp - originTs,
      reactToCallback: callback.timestamp - react.timestamp,
      full: callback.timestamp - originTs,
    };
    s.baseBlocks = callback.block - Number(originBlock);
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
