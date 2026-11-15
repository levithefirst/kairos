import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getClients, getDeployments, send } from "./_lib.js";
import { loopStatus, type LoopStatus } from "../shared/loops.js";

const done = new Map<string, LoopStatus>();

/** GET /api/run?origin=0x…&lasnaFrom=…: status of the three legs of one loop. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const origin = String(req.query.origin || "");
  if (!/^0x[0-9a-fA-F]{64}$/.test(origin)) return send(res, 400, { ok: false, error: "origin must be a tx hash" });
  const d = getDeployments();
  if (!d) return send(res, 503, { ok: false, error: "not deployed yet" });
  const key = origin.toLowerCase();
  const hit = done.get(key);
  if (hit) return send(res, 200, { ok: true, ...hit }, "public, s-maxage=3600, immutable");
  const num = (k: string) => {
    const v = String(req.query[k] ?? "");
    return /^\d{1,12}$/.test(v) ? BigInt(v) : undefined;
  };
  try {
    const s = await loopStatus(getClients(), d, origin as `0x${string}`, {
      lasnaFrom: num("lasnaFrom"),
      originBlock: num("originBlock"),
      live: true,
    });
    if (s.done) {
      if (done.size > 2000) done.clear();
      done.set(key, s);
    }
    return send(res, 200, { ok: true, ...s }, "no-store");
  } catch (e: any) {
    return send(res, 502, { ok: false, error: e?.shortMessage || String(e) });
  }
}
