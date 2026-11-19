import type { LoopStatus } from "../../shared/loops";
import type { BandPoint } from "../../shared/band";

export type { LoopStatus, BandPoint };

export type StateResponse =
  | { ok: false; deployed: boolean; error?: string }
  | {
      ok: true;
      deployed: true;
      now: number;
      baseBlock: number;
      pair: { reserve0: string; reserve1: string; priceWad: string; anchorWad: string };
      vault: {
        bal0: string;
        bal1: string;
        weightBps: number;
        rebalanceCount: number;
        lastRebalanceAt: number;
        paused: boolean;
        policy: { targetWeightBps: number; bandBps: number; maxSlippageBps: number; maxTradeBps: number; cooldownSec: number };
      };
      reactive: {
        pending: boolean;
        pendingSince?: number;
        lasnaNow?: number | null;
        requestCount: number;
        paused: boolean;
        policy: { targetWeightBps: number; bandBps: number; cooldownSec: number; pendingTimeoutSec: number; minTradeValue: string };
      };
      health: {
        vault: { balance: string; reserves: string; debt: string };
        reactive: { balance: string; reserves: string; debt: string };
        relayer: string | null;
      };
      skewer: { nextSkewAt: number };
      shares: { totalSupply: string } | null;
      guest: { available: boolean; reason: string; message: string };
      recovery?: Recovery;
      loops: LoopStatus[];
      band: { fromBlock: number; toBlock: number; blockMs: number; points: BandPoint[] } | null;
    };

export type RecordedRun = {
  run: number;
  at: string;
  originTx: string;
  reactTx: string | null;
  callbackTx: string | null;
  decision: string;
  callbackKind: string | null;
  ms: { originSeen: number | null; reactSeen: number | null; callbackSeen: number | null; callbackSeenWs: number | null; keeperSeen?: number | null };
  legs: { originToReact: number | null; reactToCallback: number | null; originToCallback: number | null; full: number | null };
  blocks: { origin: number | null; lasna: number | null; callback: number | null; baseDelta: number | null; baseDeltaMs: number | null; keeper?: number | null };
  keeperTx?: string | null;
  onchain?: { keeperMs: number | null; fullMs: number | null };
  ok: boolean;
};

type Stat = { p50: number | null; p95: number | null; min: number | null; max: number | null; n: number; method?: string };
export type RunsFile = {
  generatedAt: string | null;
  summary: null | ({ full: Stat; baseDeltaMs: Stat; keeper?: Stat; keeperOnchain?: Stat; browser?: Stat | null; passed?: number; total?: number } & Record<string, unknown>);
  runs: RecordedRun[];
};

/** One loop as shown in the hero and the session table. */
export type LiveRun = {
  id: string;
  originTx: string;
  source: "live" | "chain" | "recorded";
  clickedAt?: number;
  ms: { origin?: number; react?: number; callback?: number };
  /** True when the react and callback legs first appeared in the same 300 ms poll (leg split unknown). */
  sameTick?: boolean;
  /** True when this loop was started by "Retry the callback" (pair.sync()) instead of a skew. */
  retry?: boolean;
  status: LoopStatus | null;
  recorded?: RecordedRun;
  error?: string;
};

export type Recovery = {
  outOfBand: boolean;
  pendingAge: number | null;
  requestAge?: number | null;
  pendingExpired: boolean;
  secondsSinceSync: number;
  undelivered?: boolean;
  callbackOverdue: boolean;
  canRetry: boolean;
  relayStalled?: boolean;
  requestedAt?: number | null;
  gate?: { open: boolean; reason: string };
};
