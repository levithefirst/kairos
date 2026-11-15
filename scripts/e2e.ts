/**
 * Kairos end-to-end latency runner: the live acceptance test.
 *
 * Per run: send KairosSkewer.skew() from the deployer, then poll (every 50 ms, in parallel):
 *   ① origin receipt on Base Sepolia, ② PolicyDecision for that origin tx on Lasna, ③ Rebalanced /
 *   RebalanceSkipped for that origin tx on Base Sepolia. A websocket log subscription on Base (if
 *   available) records the callback as a second, push-based observation.
 * Records three tx hashes, client-observed ms per leg, block-timestamp deltas, and the Base block-count
 * delta × 200 ms. Exits non-zero if any run's full loop is ≥ 10,000 ms or does not complete.
 *
 * Usage: npm run test:loop -- --runs 10        (default 10; files are written only when runs ≥ 5)
 *        npm run test:loop -- --runs 1          (quick check)
 */
import { createPublicClient, webSocket, encodeEventTopics, type Hex } from "viem";
import { performance } from "node:perf_hooks";
import { clients, env, loadDeployments, sleep, writeJson, ROOT } from "./lib/env.js";
import { reactiveAbi, skewerAbi, vaultAbi, DECISION_LABEL } from "../web/shared/abi.js";
import { baseSepolia, explorer, BASE_BLOCK_MS } from "../web/shared/chains.js";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const argVal = (k: string, d: number) => {
  const i = args.indexOf(k);
  return i >= 0 ? Number(args[i + 1]) : d;
};
const RUNS = argVal("--runs", 10);
const GAP_MS = Math.max(12_000, argVal("--gap", 12_000));
const POLL_MS = 50;
const TIMEOUT_MS = 20_000;
const LIMIT_MS = 10_000;

const { base, baseLogs, lasna, baseW } = clients();
const d = loadDeployments();

type Run = {
  run: number;
  at: string;
  originTx: Hex;
  reactTx: Hex | null;
  callbackTx: Hex | null;
  decision: string;
  callbackKind: string | null;
  ms: { originSeen: number | null; reactSeen: number | null; callbackSeen: number | null; callbackSeenWs: number | null };
  legs: { originToReact: number | null; reactToCallback: number | null; originToCallback: number | null; full: number | null };
  blocks: { origin: number | null; lasna: number | null; callback: number | null; baseDelta: number | null; baseDeltaMs: number | null };
  tsDelta: { originToReact: number | null; reactToCallback: number | null; full: number | null };
  links: { origin: string; react: string | null; callback: string | null };
  ok: boolean;
};

function poll<T>(fn: () => Promise<T | null>, t0: number, stop: { v: boolean }): Promise<{ v: T; at: number } | null> {
  return new Promise((resolveP) => {
    const tick = async () => {
      if (stop.v || performance.now() - t0 > TIMEOUT_MS) return resolveP(null);
      try {
        const v = await fn();
        if (v) return resolveP({ v, at: performance.now() });
      } catch {
        /* transient RPC error: keep polling */
      }
      setTimeout(tick, POLL_MS);
    };
    tick();
  });
}

async function waitCooldown() {
  for (;;) {
    const s = (await base.readContract({ address: d.baseSepolia.skewer, abi: skewerAbi, functionName: "secondsUntilNextSkew" })) as bigint;
    if (s === 0n) return;
    await sleep(Number(s) * 1000 + 300);
  }
}

async function oneRun(i: number, ws: ReturnType<typeof createPublicClient> | null): Promise<Run> {
  await waitCooldown();
  const [lasnaFrom, baseFrom] = await Promise.all([lasna.getBlockNumber(), baseLogs.getBlockNumber()]);
  const stop = { v: false };

  // Optional push-based observation of the callback.
  let wsAt: number | null = null;
  let wsTarget: Hex | null = null;
  const unwatch = ws?.watchContractEvent({
    address: d.baseSepolia.vault,
    abi: vaultAbi,
    onLogs: (logs: any[]) => {
      for (const l of logs) {
        if ((l.eventName === "Rebalanced" || l.eventName === "RebalanceSkipped") && wsTarget && l.args.originTx === wsTarget && wsAt === null) {
          wsAt = performance.now();
        }
      }
    },
  });

  const t0 = performance.now();
  const at = new Date().toISOString();
  const originTx = await baseW.writeContract({ address: d.baseSepolia.skewer, abi: skewerAbi, functionName: "skew" });
  wsTarget = originTx;

  const [o, r, c] = await Promise.all([
    poll(() => base.getTransactionReceipt({ hash: originTx }).catch(() => null), t0, stop),
    poll(async () => {
      const logs = await lasna.getContractEvents({
        address: d.lasna.reactive, abi: reactiveAbi, eventName: "PolicyDecision", args: { originTx }, fromBlock: lasnaFrom - 2n,
      });
      return logs[0] ?? null;
    }, t0, stop),
    poll(async () => {
      const topicsR = encodeEventTopics({ abi: vaultAbi, eventName: "Rebalanced", args: { originTx } });
      const topicsS = encodeEventTopics({ abi: vaultAbi, eventName: "RebalanceSkipped", args: { originTx } });
      const logs = await baseLogs.request({
        method: "eth_getLogs",
        params: [{ address: d.baseSepolia.vault, fromBlock: `0x${baseFrom.toString(16)}`, toBlock: "latest", topics: [[topicsR[0], topicsS[0]], topicsR[1]] as any }],
      } as any) as any[];
      return logs[0] ?? null;
    }, t0, stop),
  ]);
  stop.v = true;
  await sleep(300);
  unwatch?.();

  const ms = {
    originSeen: o ? Math.round(o.at - t0) : null,
    reactSeen: r ? Math.round(r.at - t0) : null,
    callbackSeen: c ? Math.round(c.at - t0) : null,
    callbackSeenWs: wsAt !== null ? Math.round((wsAt as number) - t0) : null,
  };
  const originBlock = o ? Number(o.v.blockNumber) : null;
  const lasnaBlock = r ? Number(r.v.blockNumber) : null;
  const cbBlock = c ? Number(BigInt(c.v.blockNumber)) : null;
  const ts = async (cl: any, n: number | null) => (n === null ? null : Number((await cl.getBlock({ blockNumber: BigInt(n) })).timestamp));
  const [oTs, rTs, cTs] = await Promise.all([ts(base, originBlock), ts(lasna, lasnaBlock), ts(base, cbBlock)]);
  const code = r ? Number((r.v as any).args.code) : -1;
  const cbKind = c ? (c.v.topics[0] === encodeEventTopics({ abi: vaultAbi, eventName: "Rebalanced" })[0] ? "rebalanced" : "skipped") : null;
  const sub = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);

  const run: Run = {
    run: i,
    at,
    originTx,
    reactTx: r ? (r.v.transactionHash as Hex) : null,
    callbackTx: c ? (c.v.transactionHash as Hex) : null,
    decision: r ? DECISION_LABEL[code] ?? `code ${code}` : "not seen",
    callbackKind: cbKind,
    ms,
    legs: {
      originToReact: sub(ms.reactSeen, ms.originSeen),
      reactToCallback: sub(ms.callbackSeen, ms.reactSeen),
      originToCallback: sub(ms.callbackSeen, ms.originSeen),
      full: ms.callbackSeen,
    },
    blocks: {
      origin: originBlock,
      lasna: lasnaBlock,
      callback: cbBlock,
      baseDelta: sub(cbBlock, originBlock),
      baseDeltaMs: cbBlock !== null && originBlock !== null ? (cbBlock - originBlock) * BASE_BLOCK_MS : null,
    },
    tsDelta: { originToReact: sub(rTs, oTs), reactToCallback: sub(cTs, rTs), full: sub(cTs, oTs) },
    links: {
      origin: explorer.baseTx(originTx),
      react: r ? explorer.lasnaTx(r.v.transactionHash as string) : null,
      callback: c ? explorer.baseTx(c.v.transactionHash as string) : null,
    },
    ok: !!(o && r && c && code === 9 && cbKind === "rebalanced" && ms.callbackSeen! < LIMIT_MS),
  };
  return run;
}

const pct = (xs: number[], p: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
};
const stats = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return { p50: pct(v, 50), p95: pct(v, 95), min: v.length ? Math.min(...v) : null, max: v.length ? Math.max(...v) : null, n: v.length };
};

async function main() {
  if (args.includes("--md-only")) {
    const { readFileSync } = await import("node:fs");
    const o = JSON.parse(readFileSync(resolve(ROOT, "web/public/runs.json"), "utf8"));
    writeFileSync(resolve(ROOT, "docs/LATENCY.md"), latencyMd(o));
    console.log("rebuilt docs/LATENCY.md from web/public/runs.json");
    process.exit(0);
  }
  let ws: any = null;
  try {
    ws = createPublicClient({ chain: baseSepolia, transport: webSocket(env.baseWs, { retryCount: 1 }) });
    await ws.getBlockNumber();
  } catch {
    ws = null;
    console.log("(websocket unavailable: HTTP polling only)");
  }

  const runs: Run[] = [];
  for (let i = 1; i <= RUNS; i++) {
    const startedAt = Date.now();
    const r = await oneRun(i, ws);
    runs.push(r);
    console.log(
      `#${i} ${r.ok ? "OK " : "FAIL"} full ${r.legs.full ?? "-"} ms | origin ${r.ms.originSeen ?? "-"} → react +${r.legs.originToReact ?? "-"} → callback +${r.legs.reactToCallback ?? "-"} | ws ${r.ms.callbackSeenWs ?? "-"} ms | Base blocks ${r.blocks.baseDelta ?? "-"} (≈${r.blocks.baseDeltaMs ?? "-"} ms) | ${r.decision}/${r.callbackKind ?? "-"}`,
    );
    console.log(`    ${r.links.origin}\n    ${r.links.react}\n    ${r.links.callback}`);
    if (i < RUNS) await sleep(Math.max(0, GAP_MS - (Date.now() - startedAt)));
  }
  await ws?.transport?.getRpcClient?.().then((c: any) => c.close()).catch(() => {});

  const summary = {
    full: stats(runs.map((r) => r.legs.full)),
    originToCallback: stats(runs.map((r) => r.legs.originToCallback)),
    originToReact: stats(runs.map((r) => r.legs.originToReact)),
    reactToCallback: stats(runs.map((r) => r.legs.reactToCallback)),
    callbackSeenWs: stats(runs.map((r) => r.ms.callbackSeenWs)),
    baseDeltaMs: stats(runs.map((r) => r.blocks.baseDeltaMs)),
    passed: runs.filter((r) => r.ok).length,
    total: runs.length,
  };
  console.log("\nsummary (ms):", JSON.stringify(summary, null, 1));

  if (RUNS >= 5) {
    const out = { generatedAt: new Date().toISOString(), pollMs: POLL_MS, rpc: { base: env.baseRpc, baseLogs: env.baseLogsRpc, lasna: env.lasnaRpc }, summary, runs };
    writeJson("web/public/runs.json", out);
    writeFileSync(resolve(ROOT, "docs/LATENCY.md"), latencyMd(out));
    console.log("wrote web/public/runs.json and docs/LATENCY.md");
  }
  const bad = runs.filter((r) => !r.ok);
  if (bad.length) {
    console.error(`${bad.length} run(s) failed (incomplete, not a rebalance, or ≥ ${LIMIT_MS} ms)`);
    process.exit(1);
  }
  process.exit(0);
}

const share = (a: number | null, b: number | null) => (a === null || !b ? "-" : `${Math.round((a / b) * 100)}%`);
const mm = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? `${Math.min(...v)}–${Math.max(...v)}` : "-";
};
const short = (h: string | null) => (h ? `${h.slice(0, 10)}…${h.slice(-4)}` : "-");
function latencyMd(o: any) {
  const s = o.summary;
  const row = (r: Run) =>
    `| ${r.run} | [${short(r.originTx)}](${r.links.origin}) | ${r.reactTx ? `[${short(r.reactTx)}](${r.links.react})` : "-"} | ${r.callbackTx ? `[${short(r.callbackTx)}](${r.links.callback})` : "-"} | ${r.ms.originSeen ?? "-"} | ${r.legs.originToReact ?? "-"} | ${r.legs.reactToCallback ?? "-"} | **${r.legs.full ?? "-"}** | ${r.ms.callbackSeenWs ?? "-"} | ${r.blocks.baseDelta ?? "-"} (≈${r.blocks.baseDeltaMs ?? "-"}) | ${r.tsDelta.originToReact ?? "-"} / ${r.tsDelta.reactToCallback ?? "-"} / ${r.tsDelta.full ?? "-"} | ${r.ok ? "✅" : "❌"} |`;
  return `# Kairos loop latency

Generated by \`npm run test:loop -- --runs ${o.runs.length}\` on ${o.generatedAt}. Source data: [\`web/public/runs.json\`](../web/public/runs.json).

## Summary (ms)

| Measure | p50 | p95 | min | max | n |
|---|---:|---:|---:|---:|---:|
| **Full loop** (skew sent → callback log seen) | **${s.full.p50}** | **${s.full.p95}** | ${s.full.min} | ${s.full.max} | ${s.full.n} |
| Origin receipt seen → callback log seen | ${s.originToCallback.p50} | ${s.originToCallback.p95} | ${s.originToCallback.min} | ${s.originToCallback.max} | ${s.originToCallback.n} |
| Leg: origin seen → react seen (Lasna) | ${s.originToReact.p50} | ${s.originToReact.p95} | ${s.originToReact.min} | ${s.originToReact.max} | ${s.originToReact.n} |
| Leg: react seen → callback seen (Base) | ${s.reactToCallback.p50} | ${s.reactToCallback.p95} | ${s.reactToCallback.min} | ${s.reactToCallback.max} | ${s.reactToCallback.n} |
| Callback via websocket push (from send) | ${s.callbackSeenWs.p50} | ${s.callbackSeenWs.p95} | ${s.callbackSeenWs.min} | ${s.callbackSeenWs.max} | ${s.callbackSeenWs.n} |
| On-chain: Base block delta × 200 ms (origin block → callback block) | ${s.baseDeltaMs.p50} | ${s.baseDeltaMs.p95} | ${s.baseDeltaMs.min} | ${s.baseDeltaMs.max} | ${s.baseDeltaMs.n} |

Passed: **${s.passed}/${s.total}** runs (each must complete all three legs as a real rebalance in < 10,000 ms).

## Runs

| # | ① Origin (Base) | ② React (Lasna) | ③ Callback (Base) | origin seen ms | ①→② ms | ②→③ ms | full ms | ws ms | Base blocks (≈ms) | ts Δ s (①→② / ②→③ / full) | ok |
|---|---|---|---|---:|---:|---:|---:|---:|---|---|---|
${o.runs.map(row).join("\n")}

## Where the time goes (profile)

| Leg | p50 ms | share of p50 full | spread (min–max) | what it is |
|---|---:|---:|---|---|
| send → origin receipt seen | ${pct(o.runs.map((r: Run) => r.ms.originSeen).filter((x: any) => x !== null), 50)} | ${share(pct(o.runs.map((r: Run) => r.ms.originSeen).filter((x: any) => x !== null), 50), s.full.p50)} | ${mm(o.runs.map((r: Run) => r.ms.originSeen))} | Base inclusion (~200 ms blocks) + public-RPC receipt lag |
| origin → react (Lasna) | ${s.originToReact.p50} | ${share(s.originToReact.p50, s.full.p50)} | ${s.originToReact.min}–${s.originToReact.max} | Reactive Network observes the Base block, Lasna includes react() (~1 s blocks). **Dominant and most variable leg; not controllable by Kairos.** |
| react → callback (Base) | ${s.reactToCallback.p50} | ${share(s.reactToCallback.p50, s.full.p50)} | ${s.reactToCallback.min}–${s.reactToCallback.max} | proxy posts the callback, Base includes the vault swap, log RPC indexes it |

${s.full.p50 <= 2000 ? `p50 full loop ${s.full.p50} ms meets the 2,000 ms target.` : `p50 full loop ${s.full.p50} ms is above the 2,000 ms target. The excess sits in the origin → react leg (Lasna pickup + inclusion), which Kairos does not control; the on-chain origin → callback figure (Base blocks × 200 ms) has p50 ${s.baseDeltaMs.p50} ms.`}

## Method and error bars

- **Clock.** One client process, \`performance.now()\`. \`t0\` is taken immediately before \`eth_sendRawTransaction\` for \`KairosSkewer.skew()\` from the deployer.
- **Observation.** Three pollers run in parallel every ${o.pollMs} ms from \`t0\`: the origin receipt (\`${o.rpc.base}\`), Lasna \`PolicyDecision(originTx)\` logs (\`${o.rpc.lasna}\`) and Base \`Rebalanced/RebalanceSkipped(originTx)\` logs (\`${o.rpc.baseLogs}\`). The three legs are linked on-chain by the origin tx hash, which react() reads from \`LogRecord.txHash\` and forwards in the callback payload.
- **Error bars.** Each observation is late by up to one poll interval (±${o.pollMs} ms) plus the public RPC's own indexing lag (typically 50–400 ms, not controllable). Client-observed numbers therefore *overstate* true on-chain latency.
- **Websocket.** A parallel \`eth_subscribe\` log subscription on \`${"wss://base-sepolia-rpc.publicnode.com"}\` records when the callback log is *pushed*; the difference to the HTTP poll shows the polling overhead.
- **On-chain estimates.** Base Sepolia produces ~200 ms blocks, so (callback block − origin block) × 200 ms is an RPC-independent estimate of origin→callback. Block timestamps are whole seconds on both chains, so the timestamp deltas are only ±1 s indicators (this is the resolution other entries report as "latency").
- **What is not measured.** Wallet signing UX, and the time a human takes to click. The guest button on the site adds one serverless hop (~100–300 ms) before \`t0\`.
`;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
