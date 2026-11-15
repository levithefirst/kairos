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

export function clientIp(req: VercelRequest): string {
  const xf = req.headers["x-forwarded-for"];
  const v = Array.isArray(xf) ? xf[0] : xf;
  return (v?.split(",")[0] || req.socket?.remoteAddress || "unknown").trim();
}
