import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createWalletClient, encodeFunctionData, http, parseEther, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "../shared/chains.js";
import { pairAbi, reactiveAbi, vaultAbi } from "../shared/abi.js";
import { clientIp, env, getClients, getDeployments, recoveryStatus, sameOrigin, send } from "./_lib.js";

/**
 * POST /api/retry: re-requests a rebalance whose callback never arrived. Sends pair.sync() from the guest relayer:
 * no price move, it only re-emits Sync with the same reserves. KairosReactive ignores a pending request older than
 * its 20 s timeout, so that Sync makes react() request the rebalance again. Fixed target and calldata; no user
 * input reaches the chain. Only allowed while the vault is out of band, the request has timed out and the pair
 * has been quiet for 25 s, so it cannot be used to spam the pool.
 */
const SYNC_CALLDATA = encodeFunctionData({ abi: pairAbi, functionName: "sync" });
const MIN_RELAYER_BALANCE = parseEther("0.002");
const lastByIp = new Map<string, number>();

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return send(res, 405, { ok: false, error: "POST only" });
  if (!sameOrigin(req)) return send(res, 403, { ok: false, error: "cross-origin requests are not accepted" });
  const d = getDeployments();
  if (!d) return send(res, 503, { ok: false, error: "not deployed yet" });
  const pk = process.env.RELAYER_PRIVATE_KEY as Hex | undefined;
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) return send(res, 503, { ok: false, error: "guest relayer not configured", fallback: true });

  const ip = clientIp(req);
  const now = Date.now();
  if (now - (lastByIp.get(ip) ?? 0) < 15_000) return send(res, 429, { ok: false, error: "one retry per 15 s per visitor" });
  if (lastByIp.size > 5000) lastByIp.clear();

  const c = getClients();
  const b = d.baseSepolia;
  const r = d.lasna.reactive;
  const account = privateKeyToAccount(pk);
  try {
    const [reserves, weightBps, vPolicy, vPaused, pending, pendingSince, rPolicy, rPaused, block, lasnaBlock, bal, nonce, requestCount, rebalanceCount] = await Promise.all([
      c.base.readContract({ address: b.pair, abi: pairAbi, functionName: "getReserves" }),
      c.base.readContract({ address: b.vault, abi: vaultAbi, functionName: "currentWeightBps" }),
      c.base.readContract({ address: b.vault, abi: vaultAbi, functionName: "policy" }),
      c.base.readContract({ address: b.vault, abi: vaultAbi, functionName: "paused" }),
      c.lasna.readContract({ address: r, abi: reactiveAbi, functionName: "pending" }),
      c.lasna.readContract({ address: r, abi: reactiveAbi, functionName: "pendingSince" }),
      c.lasna.readContract({ address: r, abi: reactiveAbi, functionName: "policy" }),
      c.lasna.readContract({ address: r, abi: reactiveAbi, functionName: "paused" }),
      c.base.getBlock(),
      c.lasna.getBlock(),
      c.base.getBalance({ address: account.address }),
      c.base.getTransactionCount({ address: account.address, blockTag: "pending" }),
      c.lasna.readContract({ address: r, abi: reactiveAbi, functionName: "requestCount" }),
      c.base.readContract({ address: b.vault, abi: vaultAbi, functionName: "rebalanceCount" }),
    ]);
    const vp = vPolicy as readonly [number, number, number, number, number];
    const rp = rPolicy as readonly [number, number, number, number, bigint];
    const rec = recoveryStatus({
      requestCount: Number(requestCount), rebalanceCount: Number(rebalanceCount), senderActive: null,
      weightBps: Number(weightBps), targetBps: vp[0], bandBps: vp[1], paused: !!vPaused || !!rPaused,
      pending: !!pending, pendingSince: Number(pendingSince), pendingTimeoutSec: rp[3],
      lasnaNow: Number(lasnaBlock.timestamp), baseNow: Number(block.timestamp), lastSyncAt: Number((reserves as readonly [bigint, bigint, number])[2]),
    });
    if (!rec.canRetry) {
      const why = !rec.outOfBand ? "the vault is already in band" : "a callback is still in flight or the pool just moved";
      return send(res, 409, { ok: false, error: `No retry needed: ${why}.`, recovery: rec });
    }
    if (bal < MIN_RELAYER_BALANCE) return send(res, 503, { ok: false, error: "demo gas empty", fallback: true });

    lastByIp.set(ip, now);
    const wallet = createWalletClient({ account, chain: baseSepolia, transport: http(env.baseRpc, { retryCount: 1 }) });
    const fees = await c.base.estimateFeesPerGas();
    const hash = await wallet.sendTransaction({
      to: b.pair,
      data: SYNC_CALLDATA,
      gas: 120_000n,
      nonce,
      maxFeePerGas: fees.maxFeePerGas! * 2n,
      maxPriorityFeePerGas: fees.maxPriorityFeePerGas!,
    });
    return send(res, 200, { ok: true, originTx: hash, sentAt: Date.now(), kind: "retry" });
  } catch (e: any) {
    const msg = e?.shortMessage || String(e);
    if (/nonce/i.test(msg)) return send(res, 429, { ok: false, error: "the relayer is busy, try again in a few seconds" });
    return send(res, 503, { ok: false, error: "the testnet network is busy right now; try again in a few seconds", fallback: true, detail: msg.slice(0, 120) });
  }
}
