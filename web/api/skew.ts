import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createWalletClient, encodeFunctionData, http, parseEther, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia, SYSTEM_CONTRACT } from "../shared/chains.js";
import { payableServiceAbi, reactiveAbi, skewerAbi, vaultAbi } from "../shared/abi.js";
import { clientIp, env, getClients, getDeployments, needsSenderCheck, sameOrigin, senderActive, send } from "./_lib.js";
import { guestGate } from "../shared/gate.js";

/**
 * POST /api/skew: guest relayer. Sends KairosSkewer.skew() from a throwaway relayer key (env
 * RELAYER_PRIVATE_KEY, set only in Vercel). The target address and calldata are fixed: no user input is
 * ever forwarded on-chain. Guards, cheapest first: same-origin and a per-IP bucket (best effort: per instance,
 * and Origin can be forged by scripts), then the durable ones read from chain: one guest skew per 20 s globally,
 * one loop in flight at a time, an lREACT budget floor, and the relayer gas floor.
 */
const SKEW_CALLDATA = encodeFunctionData({ abi: skewerAbi, functionName: "skew" }); // fixed selector, no args
const MIN_RELAYER_BALANCE = parseEther("0.002");
/** Seconds added to the skewer's 10 s on-chain cooldown for the guest path: one guest skew per 20 s, globally. */
const GUEST_EXTRA_SEC = Number(process.env.GUEST_EXTRA_SEC ?? 10);
/** The guest button stops before the reactive contract drops below this (keeps ~45 loops for scripts and judges' own skews). */
const GUEST_LREACT_FLOOR = parseEther(process.env.GUEST_LREACT_FLOOR ?? "2");
const IP_WINDOW_MS = Number(process.env.SKEW_IP_WINDOW_MS ?? 15_000);
const lastByIp = new Map<string, number>();

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return send(res, 405, { ok: false, error: "POST only" });
  if (!sameOrigin(req)) return send(res, 403, { ok: false, error: "cross-origin requests are not accepted" });

  const d = getDeployments();
  if (!d) return send(res, 503, { ok: false, error: "not deployed yet" });
  const pk = process.env.RELAYER_PRIVATE_KEY as Hex | undefined;
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) {
    return send(res, 503, { ok: false, error: "guest relayer not configured: use the Basescan button", fallback: true });
  }

  const ip = clientIp(req);
  const now = Date.now();
  const last = lastByIp.get(ip) ?? 0;
  if (now - last < IP_WINDOW_MS) {
    return send(res, 429, { ok: false, error: "one guest skew per 15 s per visitor", secondsLeft: Math.ceil((IP_WINDOW_MS - (now - last)) / 1000) });
  }
  if (lastByIp.size > 5000) lastByIp.clear();

  const c = getClients();
  const account = privateKeyToAccount(pk);
  try {
    const r = d.lasna.reactive;
    const [nextSkewAt, block, bal, nonce, rEth, rRes, pending, pendingSince, lasnaBlock, requestCount, rebalanceCount, rPolicy] = await Promise.all([
      c.base.readContract({ address: d.baseSepolia.skewer, abi: skewerAbi, functionName: "nextSkewAt" }) as Promise<bigint>,
      c.base.getBlock(),
      c.base.getBalance({ address: account.address }),
      c.base.getTransactionCount({ address: account.address, blockTag: "pending" }),
      c.lasna.getBalance({ address: r }),
      c.lasna.readContract({ address: SYSTEM_CONTRACT, abi: payableServiceAbi, functionName: "reserves", args: [r] }) as Promise<bigint>,
      c.lasna.readContract({ address: r, abi: reactiveAbi, functionName: "pending" }) as Promise<boolean>,
      c.lasna.readContract({ address: r, abi: reactiveAbi, functionName: "pendingSince" }) as Promise<bigint>,
      c.lasna.getBlock(),
      c.lasna.readContract({ address: r, abi: reactiveAbi, functionName: "requestCount" }) as Promise<bigint>,
      c.base.readContract({ address: d.baseSepolia.vault, abi: vaultAbi, functionName: "rebalanceCount" }) as Promise<bigint>,
      c.lasna.readContract({ address: r, abi: reactiveAbi, functionName: "policy" }) as Promise<readonly [number, number, number, number, bigint]>,
    ]);
    // Global, chain-derived cap (holds across serverless instances and forged Origin headers): at most one guest
    // skew per GUEST_GAP_SEC, read from the skewer's own nextSkewAt (= last skew + its 10 s on-chain cooldown).
    const left = Number(nextSkewAt) + GUEST_EXTRA_SEC - Number(block.timestamp);
    if (left > 0) return send(res, 429, { ok: false, error: "the pool was just skewed", secondsLeft: left, nextSkewAt: Number(nextSkewAt) + GUEST_EXTRA_SEC });
    // One loop at a time, and rest while our last callback is undelivered on a stalled relay: the same predicate
    // /api/state uses for the button (shared/gate.ts).
    const gate = guestGate({
      pending, pendingSince: Number(pendingSince), lasnaNow: Number(lasnaBlock.timestamp), pendingTimeoutSec: rPolicy[3],
      requestCount: Number(requestCount), rebalanceCount: Number(rebalanceCount),
      senderActive: needsSenderCheck(pending, Number(requestCount), Number(rebalanceCount)) ? await senderActive(c, block.number) : false,
    });
    if (!gate.open) {
      return send(res, gate.reason === "in-flight" ? 429 : 503, { ok: false, error: gate.message, reason: gate.reason, secondsLeft: gate.reason === "in-flight" ? 5 : undefined, fallback: gate.reason !== "in-flight" });
    }
    // Budget floor: the guest path never spends the reactive contract below GUEST_LREACT_FLOOR.
    if (rEth + rRes < GUEST_LREACT_FLOOR) {
      return send(res, 503, { ok: false, error: "the demo's lREACT budget is resting, use the Basescan button", fallback: true });
    }
    if (bal < MIN_RELAYER_BALANCE) {
      return send(res, 503, { ok: false, error: "demo gas empty, use the Basescan button", fallback: true });
    }

    lastByIp.set(ip, now);
    const wallet = createWalletClient({ account, chain: baseSepolia, transport: http(env.baseRpc, { retryCount: 1 }) });
    const fees = await c.base.estimateFeesPerGas();
    const hash = await wallet.sendTransaction({
      to: d.baseSepolia.skewer,
      data: SKEW_CALLDATA,
      gas: 300_000n,
      nonce,
      maxFeePerGas: fees.maxFeePerGas! * 2n,
      maxPriorityFeePerGas: fees.maxPriorityFeePerGas!,
    });
    return send(res, 200, { ok: true, originTx: hash, sentAt: Date.now() });
  } catch (e: any) {
    const msg = e?.shortMessage || String(e);
    if (/TooEarly|nonce/i.test(msg)) return send(res, 429, { ok: false, error: "someone else just skewed it, try again in a few seconds", secondsLeft: 5 });
    // RPC overload or any other transient failure: nothing was broadcast; tell the visitor plainly.
    return send(res, 503, { ok: false, error: "the testnet network is busy right now; try again in a few seconds, or use the Basescan button", fallback: true, detail: msg.slice(0, 120) });
  }
}
