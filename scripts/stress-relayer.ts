/**
 * Stress test for the guest path: fires N simultaneous POST /api/skew at a deployed site and checks the relayer
 * cannot be made to waste gas: at most one tx per on-chain cooldown, no reverted txs, relayer nonce moves by exactly
 * the number of accepted requests. Also checks cross-origin and wrong-method requests are refused.
 * Usage: npx tsx scripts/stress-relayer.ts <site-url> [concurrency=12]
 */
import { formatEther, type Hex } from "viem";
import { appendFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { clients, loadDeployments, sleep, ROOT } from "./lib/env.js";
import { skewerAbi } from "../web/shared/abi.js";

const url = process.argv[2];
const N = Number(process.argv[3] || 12);
if (!url) throw new Error("usage: npx tsx scripts/stress-relayer.ts <site-url> [concurrency]");
const { base } = clients();
const d = loadDeployments();
const relayer = d.relayer!;

async function waitCooldown() {
  for (;;) {
    const s = (await base.readContract({ address: d.baseSepolia.skewer, abi: skewerAbi, functionName: "secondsUntilNextSkew" })) as bigint;
    if (s === 0n) return;
    await sleep(Number(s) * 1000 + 500);
  }
}

async function main() {
  const origin = new URL(url).origin;
  const post = (o = origin) => fetch(`${url}/api/skew`, { method: "POST", headers: { origin: o, "content-type": "application/json" }, body: "{}" }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

  // Guards that must hold regardless of load.
  const xo = await post("https://evil.example");
  const get = await fetch(`${url}/api/skew`).then((r) => r.status);
  console.log(`cross-origin → ${xo.status} (${xo.body.error}); GET → ${get}`);

  await waitCooldown();
  const [n0, b0] = await Promise.all([base.getTransactionCount({ address: relayer }), base.getBalance({ address: relayer })]);
  const t = Date.now();
  const res = await Promise.all(Array.from({ length: N }, () => post()));
  const ok = res.filter((r) => r.status === 200);
  const counts: Record<number, number> = {};
  for (const r of res) counts[r.status] = (counts[r.status] || 0) + 1;
  console.log(`${N} concurrent POSTs in ${Date.now() - t} ms → status counts ${JSON.stringify(counts)}`);
  const reasons = [...new Set(res.filter((r) => r.status !== 200).map((r) => r.body.error))];
  console.log(`refusal reasons: ${JSON.stringify(reasons)}`);

  // Every accepted tx must succeed on-chain (a revert would mean gas spent on a TooEarly race).
  let reverted = 0;
  for (const r of ok) {
    const rc = await base.waitForTransactionReceipt({ hash: r.body.originTx as Hex, timeout: 30_000 });
    if (rc.status !== "success") reverted++;
    console.log(`accepted ${r.body.originTx} → ${rc.status}, gas ${rc.gasUsed}`);
  }
  await sleep(2000);
  const [n1, b1] = await Promise.all([base.getTransactionCount({ address: relayer }), base.getBalance({ address: relayer })]);
  const result = { concurrency: N, accepted: ok.length, reverted, nonceDelta: n1 - n0, relayerSpentEth: formatEther(b0 - b1), counts, reasons, crossOrigin: xo.status, get };
  console.log(JSON.stringify(result));
  mkdirSync(resolve(ROOT, "docs/data"), { recursive: true });
  appendFileSync(resolve(ROOT, "docs/data/relayer-stress.jsonl"), JSON.stringify({ at: new Date().toISOString(), url, ...result, accepted_txs: ok.map((r) => r.body.originTx) }) + "\n");
  const pass = ok.length >= 1 && reverted === 0 && n1 - n0 === ok.length && xo.status === 403 && get === 405;
  console.log(pass ? "PASS: one skew per cooldown, no wasted gas" : "FAIL");
  process.exit(pass ? 0 : 1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
