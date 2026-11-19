import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createPublicClient, http, type PublicClient } from "viem";
import { baseSepolia, lasna } from "../shared/chains.js";
import { deployments } from "../shared/deployments.gen.js";
import type { Clients, Deployments } from "../shared/loops.js";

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
 * Whether a requested callback is overdue, and whether a retry may be sent. The reactive contract already
 * ignores a pending request older than pendingTimeoutSec, so the next pair Sync re-requests the rebalance; if no
 * Sync comes (nobody trades), /api/retry emits one with pair.sync(). Used by api/state.ts and api/retry.ts.
 */
export function recoveryStatus(x: {
  weightBps: number; targetBps: number; bandBps: number; paused: boolean; pending: boolean; pendingSince: number;
  pendingTimeoutSec: number; lasnaNow: number | null; baseNow: number; lastSyncAt: number;
}) {
  const outOfBand = Math.abs(x.weightBps - x.targetBps) > x.bandBps;
  const pendingAge = x.pending && x.lasnaNow !== null ? Math.max(0, x.lasnaNow - x.pendingSince) : null;
  const pendingExpired = x.pending && pendingAge !== null && pendingAge >= x.pendingTimeoutSec;
  const secondsSinceSync = Math.max(0, x.baseNow - x.lastSyncAt);
  // Overdue: out of band, and either the request timed out unanswered or nothing is in flight at all.
  const callbackOverdue = outOfBand && !x.paused && (pendingExpired || !x.pending) && secondsSinceSync >= RETRY_AFTER_SEC;
  return { outOfBand, pendingAge, pendingExpired, secondsSinceSync, callbackOverdue, canRetry: callbackOverdue };
}
/** Seconds after the last pair Sync before a retry is allowed: the 20 s pending timeout plus Lasna clock slack. */
export const RETRY_AFTER_SEC = 25;
