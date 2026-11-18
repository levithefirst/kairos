import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createWalletClient, encodeFunctionData, http, parseEther, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "../shared/chains.js";
import { skewerAbi } from "../shared/abi.js";
import { clientIp, env, getClients, getDeployments, send } from "./_lib.js";

/**
 * POST /api/skew: guest relayer. Sends KairosSkewer.skew() from a throwaway relayer key (env
 * RELAYER_PRIVATE_KEY, set only in Vercel). The target address and calldata are fixed: no user input is
 * ever forwarded on-chain. Guards, cheapest first: same-origin, per-IP bucket, on-chain cooldown (zero gas
 * wasted), relayer gas floor.
 */
const SKEW_CALLDATA = encodeFunctionData({ abi: skewerAbi, functionName: "skew" }); // fixed selector, no args
const MIN_RELAYER_BALANCE = parseEther("0.002");
const IP_WINDOW_MS = Number(process.env.SKEW_IP_WINDOW_MS ?? 15_000);
const lastByIp = new Map<string, number>();

function sameOrigin(req: VercelRequest): boolean {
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
    return send(res, 429, { ok: false, error: "one skew per 15 s per visitor", secondsLeft: Math.ceil((IP_WINDOW_MS - (now - last)) / 1000) });
  }
  if (lastByIp.size > 5000) lastByIp.clear();

  const c = getClients();
  const account = privateKeyToAccount(pk);
  try {
    const [nextSkewAt, block, bal, nonce] = await Promise.all([
      c.base.readContract({ address: d.baseSepolia.skewer, abi: skewerAbi, functionName: "nextSkewAt" }) as Promise<bigint>,
      c.base.getBlock(),
      c.base.getBalance({ address: account.address }),
      c.base.getTransactionCount({ address: account.address, blockTag: "pending" }),
    ]);
    const left = Number(nextSkewAt) - Number(block.timestamp);
    if (left > 0) return send(res, 429, { ok: false, error: "the pool was just skewed", secondsLeft: left, nextSkewAt: Number(nextSkewAt) });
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
