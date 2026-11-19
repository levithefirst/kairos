import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createPublicClient, http, type PublicClient } from "viem";
import { baseSepolia, lasna } from "../shared/chains.js";
import { deployments } from "../shared/deployments.gen.js";
import type { Clients, Deployments } from "../shared/loops.js";
import { guestGate } from "../shared/gate.js";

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

/** Only ask the chain about the sender when our own callback could be missing (saves two RPC calls per poll). */
export function needsSenderCheck(pending: boolean, requestCount: number, rebalanceCount: number) {
  return pending && requestCount > rebalanceCount;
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
export function recoveryStatus(x: {
  weightBps: number; targetBps: number; bandBps: number; paused: boolean; pending: boolean; pendingSince: number;
  pendingTimeoutSec: number; lasnaNow: number | null; baseNow: number; lastSyncAt: number;
  requestCount: number; rebalanceCount: number; senderActive: boolean | null;
}) {
  const gate = guestGate(x);
  const { pendingAge, pendingExpired, undelivered } = gate;
  const outOfBand = Math.abs(x.weightBps - x.targetBps) > x.bandBps;
  const secondsSinceSync = Math.max(0, x.baseNow - x.lastSyncAt);
  const quiet = secondsSinceSync >= RETRY_AFTER_SEC;
  const canRetry = outOfBand && !x.paused && quiet && (undelivered || !x.pending);
  const callbackOverdue = undelivered || canRetry;
  const relayStalled = gate.reason === "relay-stalled" || gate.reason === "relay-unknown";
  return {
    outOfBand, pendingAge, pendingExpired, secondsSinceSync, undelivered, callbackOverdue, canRetry, relayStalled,
    requestedAt: undelivered ? x.pendingSince : null,
    gate,
  };
}
/** Seconds after the last pair Sync before a retry is allowed: the 20 s pending timeout plus Lasna clock slack. */
export const RETRY_AFTER_SEC = 25;
