/**
 * Kairos vs keeper benchmark: N live loops on Base Sepolia + Lasna, the evidence behind docs/LATENCY.md.
 *
 * Per run: send KairosSkewer.skew() from the deployer (one market move), then, polling every 50 ms in parallel:
 *   Kairos  ① origin receipt (Base) → ② PolicyDecision(originTx) (Lasna) → ③ Rebalanced(originTx) (Base)
 *   Keeper  KeeperVault.Rebalanced (Base), sent by scripts/keeper.ts (must be running) for the same move.
 * Records every hash, client-observed ms, on-chain times, gas, and what each rebalance actually cost:
 *   - Kairos on Base: the vault's funds (balance + callback-proxy reserves) just before vs at the callback block;
 *   - Kairos on Lasna: KairosReactive's funds (balance + system reserves) before vs at each of the loop's own
 *     react() blocks (origin decision, own-swap Sync, Holdings). Blocks shared with a react() caused by the keeper's
 *     swap are excluded from the cost figures (counted separately), never estimated;
 *   - Keeper: its tx fee from the receipt (gasUsed × effectiveGasPrice + L1 data fee).
 * On-chain clock: Base Sepolia blocks are exactly 200 ms apart (measured over 100,000 blocks), so a Base block number
 * is a millisecond timestamp (anchored once). Lasna timestamps are whole seconds, so legs touching Lasna are ±1 s.
 *
 * Usage: npx tsx scripts/keeper.ts &   then   npx tsx scripts/bench.ts --runs 50
 * Writes: web/public/runs.json, docs/data/bench-runs.csv (then run scripts/gen-numbers.ts).
 */
import { encodeEventTopics, type Address, type Hex } from "viem";
import { performance } from "node:perf_hooks";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { clients, env, loadDeployments, sleep, writeJson, ROOT } from "./lib/env.js";
import { keeperVaultAbi, payableServiceAbi, reactiveAbi, skewerAbi, vaultAbi, DECISION_LABEL } from "../web/shared/abi.js";
import { CALLBACK_PROXY, SYSTEM_CONTRACT, explorer, BASE_BLOCK_MS } from "../web/shared/chains.js";

const args = process.argv.slice(2);
const argVal = (k: string, dflt: number) => (args.includes(k) ? Number(args[args.indexOf(k) + 1]) : dflt);
const RUNS = argVal("--runs", 50);
const GAP_MS = Math.max(12_000, argVal("--gap", 12_000));
const POLL_MS = 50;
const TIMEOUT_MS = 20_000;
const LIMIT_MS = 10_000;

const { base, baseLogs, lasna, baseW } = clients();
const d = loadDeployments();
const VAULT = d.baseSepolia.vault;
const KV = d.baseSepolia.keeperVault as Address;
const REACTIVE = d.lasna.reactive;
if (!KV) throw new Error("no keeperVault deployed");

const T_REB = encodeEventTopics({ abi: vaultAbi, eventName: "Rebalanced" })[0];
const T_SKIP = encodeEventTopics({ abi: vaultAbi, eventName: "RebalanceSkipped" })[0];

type Seen<T> = { v: T; at: number } | null;
function poll<T>(fn: () => Promise<T | null>, t0: number): Promise<Seen<T>> {
  return new Promise((res) => {
    const tick = async () => {
      if (performance.now() - t0 > TIMEOUT_MS) return res(null);
      try {
        const v = await fn();
        if (v) return res({ v, at: performance.now() });
      } catch {}
      setTimeout(tick, POLL_MS);
    };
    tick();
  });
}

// ---- on-chain clock: Base block → ms (exact 200 ms grid), anchored at a block where the timestamp ticks over
let anchor: { n: number; ms: number } | null = null;
async function initAnchor() {
  let n = Number(await base.getBlockNumber()) - 2;
  for (let i = 0; i < 12; i++, n--) {
    const [a, b] = await Promise.all([base.getBlock({ blockNumber: BigInt(n) }), base.getBlock({ blockNumber: BigInt(n - 1) })]);
    if (a.timestamp !== b.timestamp) {
      anchor = { n, ms: Number(a.timestamp) * 1000 };
      return;
    }
  }
  throw new Error("could not anchor the Base clock");
}
const baseMs = (n: number) => anchor!.ms + (n - anchor!.n) * BASE_BLOCK_MS;
const tsCache = new Map<string, number>();
async function ts(c: typeof base | typeof lasna, n: number) {
  const k = `${c === base ? "b" : "l"}${n}`;
  if (!tsCache.has(k)) tsCache.set(k, Number((await c.getBlock({ blockNumber: BigInt(n) })).timestamp));
  return tsCache.get(k)!;
}

async function vaultFunds(block: bigint) {
  const [bal, res] = await Promise.all([
    base.getBalance({ address: VAULT, blockNumber: block }),
    base.readContract({ address: CALLBACK_PROXY, abi: payableServiceAbi, functionName: "reserves", args: [VAULT], blockNumber: block }) as Promise<bigint>,
  ]);
  return bal + res;
}
async function reactiveFunds(block: bigint) {
  const [bal, res] = await Promise.all([
    lasna.getBalance({ address: REACTIVE, blockNumber: block }),
    lasna.readContract({ address: SYSTEM_CONTRACT, abi: payableServiceAbi, functionName: "reserves", args: [REACTIVE], blockNumber: block }) as Promise<bigint>,
  ]);
  return bal + res;
}

async function waitCooldown() {
  for (;;) {
    const s = (await base.readContract({ address: d.baseSepolia.skewer, abi: skewerAbi, functionName: "secondsUntilNextSkew" })) as bigint;
    if (s === 0n) return;
    await sleep(Number(s) * 1000 + 300);
  }
}

async function run(i: number) {
  await waitCooldown();
  const [lasnaFrom, baseFrom] = await Promise.all([lasna.getBlockNumber(), baseLogs.getBlockNumber()]);
  const t0 = performance.now();
  const at = new Date().toISOString();
  const originTx = await baseW.writeContract({ address: d.baseSepolia.skewer, abi: skewerAbi, functionName: "skew" });

  const [o, r, c, k] = await Promise.all([
    poll(() => base.getTransactionReceipt({ hash: originTx }).catch(() => null), t0),
    poll(async () => (await lasna.getContractEvents({ address: REACTIVE, abi: reactiveAbi, eventName: "PolicyDecision", args: { originTx }, fromBlock: lasnaFrom - 2n }))[0] ?? null, t0),
    poll(async () => {
      const t = encodeEventTopics({ abi: vaultAbi, eventName: "Rebalanced", args: { originTx } });
      const logs = (await baseLogs.request({ method: "eth_getLogs", params: [{ address: VAULT, fromBlock: `0x${baseFrom.toString(16)}`, toBlock: "latest", topics: [[T_REB, T_SKIP], t[1]] }] } as any)) as any[];
      return logs[0] ?? null;
    }, t0),
    poll(async () => {
      const logs = (await baseLogs.request({ method: "eth_getLogs", params: [{ address: KV, fromBlock: `0x${baseFrom.toString(16)}`, toBlock: "latest", topics: [[T_REB, T_SKIP]] }] } as any)) as any[];
      return logs[0] ?? null;
    }, t0),
  ]);
  const ms = (s: Seen<unknown>) => (s ? Math.round(s.at - t0) : null);

  const originBlock = o ? Number(o.v.blockNumber) : null;
  const reactBlock = r ? Number(r.v.blockNumber) : null;
  const cbBlock = c ? Number(BigInt(c.v.blockNumber)) : null;
  const kBlock = k ? Number(BigInt(k.v.blockNumber)) : null;
  const code = r ? Number((r.v as any).args.code) : -1;
  const cbTx = c ? (c.v.transactionHash as Hex) : null;
  const kTx = k ? (k.v.transactionHash as Hex) : null;
  const reactTx = r ? (r.v.transactionHash as Hex) : null;
  const reactTs = reactBlock !== null ? await ts(lasna, reactBlock) : null;

  // Let the echo react()s (own-swap Sync, Holdings) land on Lasna before measuring Lasna cost.
  let lasnaLogs: any[] = [];
  if (cbTx) {
    for (let w = 0; w < 30; w++) {
      lasnaLogs = await lasna.getContractEvents({ address: REACTIVE, abi: reactiveAbi, fromBlock: lasnaFrom - 2n });
      if (lasnaLogs.some((l: any) => l.eventName === "HoldingsMirrored" && l.args.originTx === cbTx)) break;
      await sleep(300);
    }
  }
  // Group our react() txs by block and classify them.
  const byBlock = new Map<number, Set<string>>();
  const txGas = new Map<string, bigint>();
  for (const l of lasnaLogs) {
    const ot = (l.args.originTx as string | undefined)?.toLowerCase();
    const cls = ot === originTx.toLowerCase() || ot === cbTx?.toLowerCase() ? "loop" : ot === kTx?.toLowerCase() ? "keeper" : "other";
    const b = Number(l.blockNumber);
    if (!byBlock.has(b)) byBlock.set(b, new Set());
    byBlock.get(b)!.add(cls);
    if (cls === "loop") txGas.set(l.transactionHash, 0n);
  }
  let lasnaCharge: bigint | null = 0n;
  let lasnaClean = true;
  for (const [b, set] of byBlock) {
    if (!set.has("loop")) continue;
    if (set.size > 1) {
      lasnaClean = false;
      continue;
    }
    lasnaCharge! += (await reactiveFunds(BigInt(b - 1))) - (await reactiveFunds(BigInt(b)));
  }
  if (!lasnaClean) lasnaCharge = null;
  let reactGas = 0n;
  for (const h of txGas.keys()) reactGas += (await lasna.getTransactionReceipt({ hash: h as Hex })).gasUsed;

  const cbRcpt = cbTx ? await base.getTransactionReceipt({ hash: cbTx }) : null;
  const kRcpt = kTx ? await base.getTransactionReceipt({ hash: kTx }) : null;
  const baseCharge = cbBlock !== null ? (await vaultFunds(BigInt(cbBlock - 1))) - (await vaultFunds(BigInt(cbBlock))) : null;
  const fee = (rc: any) => (rc ? rc.gasUsed * rc.effectiveGasPrice + (rc.l1Fee ?? 0n) : null);

  const sub = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);
  const oMs = originBlock !== null ? baseMs(originBlock) : null;
  const cbKind = c ? (c.v.topics[0] === T_REB ? "rebalanced" : "skipped") : null;
  const res = {
    run: i,
    at,
    originTx,
    reactTx,
    callbackTx: cbTx,
    keeperTx: kTx,
    decision: r ? DECISION_LABEL[code] ?? `code ${code}` : "not seen",
    callbackKind: cbKind,
    keeperKind: k ? (k.v.topics[0] === T_REB ? "rebalanced" : "skipped") : null,
    ms: { originSeen: ms(o), reactSeen: ms(r), callbackSeen: ms(c), callbackSeenWs: null, keeperSeen: ms(k) },
    legs: {
      originToReact: sub(ms(r), ms(o)),
      reactToCallback: sub(ms(c), ms(r)),
      originToCallback: sub(ms(c), ms(o)),
      full: ms(c),
    },
    blocks: {
      origin: originBlock,
      lasna: reactBlock,
      callback: cbBlock,
      keeper: kBlock,
      baseDelta: sub(cbBlock, originBlock),
      baseDeltaMs: cbBlock !== null && originBlock !== null ? (cbBlock - originBlock) * BASE_BLOCK_MS : null,
    },
    onchain: {
      originMs: oMs,
      reactTs,
      originToReactMs: reactTs !== null && oMs !== null ? reactTs * 1000 - oMs : null,
      reactToCallbackMs: reactTs !== null && cbBlock !== null ? baseMs(cbBlock) - reactTs * 1000 : null,
      fullMs: cbBlock !== null && originBlock !== null ? (cbBlock - originBlock) * BASE_BLOCK_MS : null,
      keeperMs: kBlock !== null && originBlock !== null ? (kBlock - originBlock) * BASE_BLOCK_MS : null,
    },
    gas: {
      callbackTx: cbRcpt ? Number(cbRcpt.gasUsed) : null,
      reactTxs: Number(reactGas),
      reactTxCount: txGas.size,
      keeperTx: kRcpt ? Number(kRcpt.gasUsed) : null,
    },
    cost: {
      kairosBaseChargeWei: baseCharge !== null ? baseCharge.toString() : null,
      kairosLasnaChargeWei: lasnaCharge !== null ? lasnaCharge.toString() : null,
      lasnaClean,
      callbackTxFeeWei: fee(cbRcpt)?.toString() ?? null,
      keeperFeeWei: fee(kRcpt)?.toString() ?? null,
      baseGasPriceWei: cbRcpt ? cbRcpt.effectiveGasPrice.toString() : null,
    },
    links: {
      origin: explorer.baseTx(originTx),
      react: reactTx ? explorer.lasnaTx(reactTx) : null,
      callback: cbTx ? explorer.baseTx(cbTx) : null,
      keeper: kTx ? explorer.baseTx(kTx) : null,
    },
    ok: !!(o && r && c && code === 9 && cbKind === "rebalanced" && ms(c)! < LIMIT_MS),
  };
  return res;
}

const CSV_COLS = [
  "run", "at_utc", "ok", "origin_tx", "origin_block", "react_tx", "react_lasna_block", "react_lasna_ts", "decision",
  "callback_tx", "callback_block", "callback_kind", "keeper_tx", "keeper_block", "keeper_kind",
  "client_origin_ms", "client_react_ms", "client_callback_ms", "client_keeper_ms",
  "onchain_origin_to_react_ms", "onchain_react_to_callback_ms", "onchain_full_ms", "onchain_keeper_ms",
  "callback_tx_gas", "react_tx_gas_total", "react_tx_count", "keeper_tx_gas",
  "kairos_base_charge_wei", "kairos_lasna_charge_wei", "lasna_cost_clean", "callback_tx_fee_wei", "keeper_fee_wei", "base_gas_price_wei",
  "origin_link", "react_link", "callback_link", "keeper_link",
];
function csvRow(r: any) {
  const v = [
    r.run, r.at, r.ok, r.originTx, r.blocks.origin, r.reactTx, r.blocks.lasna, r.onchain.reactTs, r.decision,
    r.callbackTx, r.blocks.callback, r.callbackKind, r.keeperTx, r.blocks.keeper, r.keeperKind,
    r.ms.originSeen, r.ms.reactSeen, r.ms.callbackSeen, r.ms.keeperSeen,
    r.onchain.originToReactMs, r.onchain.reactToCallbackMs, r.onchain.fullMs, r.onchain.keeperMs,
    r.gas.callbackTx, r.gas.reactTxs, r.gas.reactTxCount, r.gas.keeperTx,
    r.cost.kairosBaseChargeWei, r.cost.kairosLasnaChargeWei, r.cost.lasnaClean, r.cost.callbackTxFeeWei, r.cost.keeperFeeWei, r.cost.baseGasPriceWei,
    r.links.origin, r.links.react, r.links.callback, r.links.keeper,
  ];
  return v.map((x) => (x === null || x === undefined ? "" : String(x))).join(",");
}

async function main() {
  const hb = resolve(ROOT, "scripts/.cache/keeper-heartbeat.json");
  if (!existsSync(hb) || Date.now() - JSON.parse(readFileSync(hb, "utf8")).at > 30_000) {
    throw new Error("keeper is not running: start `npx tsx scripts/keeper.ts` first");
  }
  await initAnchor();
  const runs: any[] = [];
  for (let i = 1; i <= RUNS; i++) {
    const started = Date.now();
    const r = await run(i);
    runs.push(r);
    console.log(
      `#${i} ${r.ok ? "OK " : "FAIL"} kairos ${r.legs.full ?? "-"} ms (chain ${r.onchain.fullMs ?? "-"}) | keeper ${r.ms.keeperSeen ?? "-"} ms (chain ${r.onchain.keeperMs ?? "-"}) | gas cb ${r.gas.callbackTx} react ${r.gas.reactTxs}/${r.gas.reactTxCount} keeper ${r.gas.keeperTx} | lasna clean ${r.cost.lasnaClean}`,
    );
    // persist as we go: a long batch should never lose data
    const dir = resolve(ROOT, "docs/data");
    mkdirSync(dir, { recursive: true });
    writeFileSync(resolve(dir, "bench-runs.csv"), [CSV_COLS.join(","), ...runs.map(csvRow)].join("\n") + "\n");
    writeJson("docs/data/bench-runs.json", { generatedAt: new Date().toISOString(), pollMs: POLL_MS, rpc: { base: env.baseRpc, baseLogs: env.baseLogsRpc, lasna: env.lasnaRpc }, deployments: { vault: VAULT, reactive: REACTIVE, keeperVault: KV }, runs });
    if (i < RUNS) await sleep(Math.max(0, GAP_MS - (Date.now() - started)));
  }
  const bad = runs.filter((r) => !r.ok).length;
  console.log(`\n${RUNS - bad}/${RUNS} passed. Next: npx tsx scripts/gen-numbers.ts`);
  process.exit(bad ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
