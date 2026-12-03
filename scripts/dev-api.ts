/**
 * LOCAL TEST ONLY. Serves web/api/*.ts on :3001 with a minimal Vercel req/res adapter, for `vite dev`
 * (proxied) and Playwright. Usage: npx tsx scripts/dev-api.ts
 */
import { createServer } from "node:http";
import { URL } from "node:url";

const routes: Record<string, () => Promise<any>> = {
  "/api/state": () => import("../web/api/state.js"),
  "/api/skew": () => import("../web/api/skew.js"),
  "/api/run": () => import("../web/api/run.js"),
  "/api/v3": () => import("../web/api/v3.js"),
};
createServer(async (req, res) => {
  const u = new URL(req.url || "/", "http://localhost");
  const load = routes[u.pathname];
  if (!load) { res.statusCode = 404; return res.end("not found"); }
  const mod = await load();
  const vreq: any = Object.assign(req, { query: Object.fromEntries(u.searchParams), body: undefined });
  const vres: any = Object.assign(res, {
    status(c: number) { res.statusCode = c; return vres; },
    send(b: string) { res.end(b); return vres; },
    json(b: unknown) { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(b)); return vres; },
  });
  try { await mod.default(vreq, vres); } catch (e) { res.statusCode = 500; res.end(String(e)); }
}).listen(3001, () => console.log("dev api on :3001"));
