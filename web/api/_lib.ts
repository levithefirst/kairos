import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createPublicClient, http, type PublicClient } from "viem";
import { baseSepolia, lasna } from "../shared/chains.js";
import { deployments } from "../shared/deployments.gen.js";
import type { Clients, Deployments } from "../shared/loops.js";
import { guestGate, lastRequestFromLoops, mayBeUndelivered, type GateInput, type LastRequest } from "../shared/gate.js";
import { recentLoops, type LoopStatus } from "../shared/loops.js";

export const env = {
  baseRpc: process.env.BASE_SEPOLIA_RPC || "https://sepolia.base.org",
  baseLogsRpc: process.env.BASE_SEPOLIA_LOGS_RPC || "https://base-sepolia-rpc.publicnode.com",
  baseLogsMaxRange: BigInt(process.env.BASE_SEPOLIA_LOGS_MAX_RANGE || "4000"),
  lasnaRpc: process.env.LASNA_RPC || "https://lasna-rpc.rnk.dev/",
};

let cached: Clients | null = null;
export function getClients(): Clients {
  if (cached) return cached;
  cached = {
    base: createPublicClient({ chain: baseSepolia, transport: http(env.baseRpc, { retryCount: 2, timeout: 6000 }) }) as PublicClient,
    baseLogs: createPublicClient({ chain: baseSepolia, transport: http(env.baseLogsRpc, { retryCount: 2, timeout: 6000 }) }) as PublicClient,
    baseLogsMaxRange: env.baseLogsMaxRange,
    lasna: createPublicClient({ chain: lasna, transport: http(env.lasnaRpc, { retryCount: 2, timeout: 6000 }) }) as PublicClient,
  };
  return cached;
}

export function getDeployments(): Deployments | null {
  return deployments;
}

export function send(res: VercelResponse, status: number, body: unknown, cache = "no-store") {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cache);
  res.status(status).send(JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
}

/** Same-origin check for the POST endpoints (plus ALLOWED_ORIGINS for previews). */
export function sameOrigin(req: VercelRequest): boolean {
  const origin = req.headers.origin;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  if (!origin || !host) return false;
  try {
    const o = new URL(origin);
    const allowed = (process.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
    return o.host === host || allowed.includes(o.origin);
  } catch {
    return false;
  }
}

export function clientIp(req: VercelRequest): string {
  const xf = req.headers["x-forwarded-for"];
  const v = Array.isArray(xf) ? xf[0] : xf;
  return (v?.split(",")[0] || req.socket?.remoteAddress || "unknown").trim();
}

/**
 * Address that has sent every Kairos callback on Base Sepolia so far (the Reactive Network's callback sender,
 * observed from our callback txs, e.g. run #50). Used only as a health signal: if it has sent nothing for
 * RELAY_IDLE_BLOCKS while one of our callbacks is overdue, Base Sepolia delivery is treated as stalled.
 */
export const REACTIVE_BASE_SENDER = "0xF7E866D726658F6C3F14B8EE537fe268a4D91DDb" as const;
/** ≈ 5 minutes of Base Sepolia blocks (200 ms each). */
export const RELAY_IDLE_BLOCKS = 1500n;

/**
 * Whether the Reactive callback sender on Base Sepolia sent any tx in the last RELAY_IDLE_BLOCKS: true / false,
 * or null when the check failed (callers fail closed on null; the next poll re-checks).
 */
export async function senderActive(c: Clients, latest: bigint): Promise<boolean | null> {
  try {
    const [now, before] = await Promise.all([
      c.base.getTransactionCount({ address: REACTIVE_BASE_SENDER, blockNumber: latest }),
      c.base.getTransactionCount({ address: REACTIVE_BASE_SENDER, blockNumber: latest - RELAY_IDLE_BLOCKS }),
    ]);
    return now !== before;
  } catch {
    return null;
  }
}

/**
 * Whether a requested callback is overdue, whether a retry can help, and whether the guest skew should rest.
 * - undelivered: KairosReactive still has a pending request past its 20 s timeout and more requests than the
 *   vault has rebalances, i.e. the callback never landed. Shown whether or not the vault is in band.
 * - canRetry: only when re-requesting can help: the vault is out of band and the pair has been quiet for 25 s.
 *   (KairosReactive ignores a pending request older than its timeout, so a new Sync re-requests.)
 * - relayStalled: undelivered and the Reactive callback sender on Base has been idle for ~5 min. The guest
 *   skew rests until deliveries resume (sender active again, or our callback lands and clears pending).
 */
export function recoveryStatus(x: GateInput & {
  weightBps: number; targetBps: number; bandBps: number; paused: boolean; baseNow: number; lastSyncAt: number;
}) {
  const gate = guestGate(x);
  const { requestAge, undelivered, requestedAt } = gate;
  const outOfBand = Math.abs(x.weightBps - x.targetBps) > x.bandBps;
  const secondsSinceSync = Math.max(0, x.baseNow - x.lastSyncAt);
  const quiet = secondsSinceSync >= RETRY_AFTER_SEC;
  const inFlight = gate.reason === "in-flight";
  const canRetry = outOfBand && !x.paused && quiet && !inFlight;
  const callbackOverdue = undelivered || canRetry;
  const relayStalled = gate.reason === "relay-stalled" || gate.reason === "relay-unknown";
  return {
    outOfBand, requestAge, pendingAge: requestAge, pendingExpired: undelivered, secondsSinceSync, undelivered,
    callbackOverdue, canRetry, relayStalled, requestedAt, gate,
  };
}
/** Seconds after the last pair Sync before a retry is allowed: the 20 s pending timeout plus Lasna clock slack. */
export const RETRY_AFTER_SEC = 25;

/** Per-instance cache of finished loops (shared by state, skew and retry). */
export const loopCache = new Map<string, LoopStatus>();

/** Latest request and its delivery (null if unreadable), via the same loop reconstruction the page shows. */
export async function latestRequest(c: Clients, d: Deployments, n = 1): Promise<{ loops: LoopStatus[] | null; last: LastRequest | null }> {
  const loops = await recentLoops(c, d, n, loopCache).catch(() => null);
  return { loops, last: lastRequestFromLoops(loops) };
}

/** Sender hint, only fetched when a callback could be missing. */
export async function senderHint(c: Clients, latest: bigint, x: Pick<GateInput, "lastRequest" | "pending">) {
  return mayBeUndelivered(x) ? senderActive(c, latest) : false;
}
