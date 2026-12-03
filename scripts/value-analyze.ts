// Turns docs/data/value-raw.json (+ bench-runs.csv, numbers.json) into the figures on /value and docs/VALUE.md.
//   npx tsx scripts/value-analyze.ts   ->  web/src/value/value.gen.json
// Everything is replayed from on-chain events at one pinned block. The only modelled part is `model` (clearly flagged).
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const raw = JSON.parse(readFileSync(resolve(ROOT, "docs/data/value-raw.json"), "utf8"));
const numbers = JSON.parse(readFileSync(resolve(ROOT, "docs/data/numbers.json"), "utf8"));
const csv = readFileSync(resolve(ROOT, "docs/data/bench-runs.csv"), "utf8").trim().split("\n");
const head = csv[0].split(",");
const bench = csv.slice(1).map((l) => Object.fromEntries(l.split(",").map((v, i) => [head[i], v])));

const E18 = 1e18;
const TARGET = 5000;
const BAND = 150;
const BLOCK_S = 0.2; // Base Sepolia: 200 ms blocks (measured in docs/LATENCY.md)
const FEE = 0.003; // Uniswap V2 pair fee
const ts = (b: number): number => raw.blockTs[b];
// Tx hashes are stored as explorer URLs: scripts/check-secrets.sh treats a bare 64-hex string outside docs/data as a possible key.
const txUrl = (h: string) => `https://sepolia.basescan.org/tx/${h}`;
const num = (s: string) => Number(BigInt(s)) / E18;
const oob = (w: number) => Math.max(0, Math.abs(w - TARGET) - BAND);
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };
const pctl = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; };

// ---- unified, ordered timeline -------------------------------------------------------------------------------
type Ev = { block: number; idx: number; kind: "sync" | "hold" | "reb" | "skip"; a?: any };
const evs: Ev[] = [
  ...raw.sync.map((e: any) => ({ block: e.block, idx: e.idx, kind: "sync", a: e.args })),
  ...raw.vault.filter((e: any) => e.ev === "Holdings").map((e: any) => ({ block: e.block, idx: e.idx, kind: "hold", a: e.args, tx: e.tx })),
  ...raw.vault.filter((e: any) => e.ev === "Rebalanced").map((e: any) => ({ block: e.block, idx: e.idx, kind: "reb", a: e.args, tx: e.tx })),
].sort((x: Ev, y: Ev) => x.block - y.block || x.idx - y.idx) as Ev[];

const dep = raw.vault.find((e: any) => e.ev === "Deposit").args;
const hold0 = { h0: num(dep.amount0), h1: num(dep.amount1) }; // the hold-only baseline: the deposit, never traded
const depositBlock = raw.vault.find((e: any) => e.ev === "Deposit").block;
const ethIsToken0: boolean = raw.deployments.ethIsToken0;
if (ethIsToken0) throw new Error("this analysis assumes token0 = kUSD (deployments.ethIsToken0 = false)");

// Chainlink ETH/USD (8 decimals) by block: last AnswerUpdated at or before the block.
const answers: { block: number; p: number; t: number }[] = raw.answers.map((a: any) => ({ block: a.block, p: Number(a.p) / 1e8, t: a.t }));
const clAt = (block: number) => { let lo = 0, hi = answers.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (answers[m].block <= block) { r = m; lo = m + 1; } else hi = m - 1; } return r < 0 ? answers[0].p : answers[r].p; };

const w0 = (h0: number, h1: number, P: number) => (h0 * 1e4) / (h0 + h1 * P); // token0 (kUSD) value weight, bps

type Pt = { block: number; idx: number; t: number; P: number; k: [number, number]; kind: string };
const pts: Pt[] = [];
let R: [number, number] | null = null;
let K: [number, number] = [hold0.h0, hold0.h1];
for (const e of evs) {
  if (e.block < depositBlock) continue;
  if (e.kind === "sync") R = [num(e.a.reserve0), num(e.a.reserve1)];
  if (e.kind === "hold") K = [num(e.a.bal0), num(e.a.bal1)];
  if (!R || (e.kind !== "sync" && e.kind !== "hold")) continue;
  pts.push({ block: e.block, idx: e.idx, t: ts(e.block), P: R[0] / R[1], k: [...K], kind: e.kind });
}
// value of the pool price actually quoted by the pair, at snapshot
const last = pts[pts.length - 1];
const Pend = last.P;
const CLend = clAt(raw.head);

// ---- 1. drift ------------------------------------------------------------------------------------------------
// Window = the recorded 50-loop batch (bench-runs.csv), padded by a few seconds.
const bFrom = Number(bench[0].origin_block) - 50;
const bTo = Number(bench[bench.length - 1].callback_block) + 25;
// The state in force when the window opens (last log before it) is the first point, so the chart does not start from nothing.
const pre = [...pts].reverse().find((p) => p.block < bFrom)!;
const win = [{ ...pre, block: bFrom }, ...pts.filter((p) => p.block >= bFrom && p.block <= bTo)];
// Step series, one point per state change, at exact block times (200 ms blocks).
const t0 = ts(pts.find((p) => p.block >= bFrom)!.block) - (pts.find((p) => p.block >= bFrom)!.block - bFrom) * BLOCK_S;
const driftSeries = win.map((p) => ({
  s: +(((p.block - bFrom) * BLOCK_S)).toFixed(2),
  hold: Math.round(oob(w0(hold0.h0, hold0.h1, p.P))),
  kairos: Math.round(oob(w0(p.k[0], p.k[1], p.P))),
  wHold: Math.round(w0(hold0.h0, hold0.h1, p.P)),
  wKairos: Math.round(w0(p.k[0], p.k[1], p.P)),
}));
// Time-weighted share of the window spent out of band (state is piecewise-constant between logs).
const dur = (key: "hold" | "kairos") => {
  let outS = 0, inS = 0;
  for (let i = 0; i < win.length; i++) {
    const a = win[i], b = win[i + 1] ?? { block: bTo };
    const d = (b.block - a.block) * BLOCK_S;
    (key === "hold" ? oob(w0(hold0.h0, hold0.h1, a.P)) : oob(w0(a.k[0], a.k[1], a.P))) > 0 ? (outS += d) : (inS += d);
  }
  return { outS, totalS: outS + inS, share: outS / (outS + inS) };
};
const driftWindow = { from: bFrom, to: bTo, seconds: (bTo - bFrom) * BLOCK_S, startUtc: new Date(t0 * 1000).toISOString(), hold: dur("hold"), kairos: dur("kairos") };

// Per-rebalance (all executed rebalances in the snapshot): push size, recovery time, hold's drift at the same moment.
const rebs = raw.vault.filter((e: any) => e.ev === "Rebalanced");
const perPush = rebs.map((e: any, i: number) => {
  const a = e.args;
  const wb = Number(a.weightBeforeBps), wa = Number(a.weightAfterBps);
  const originBlock = Number(a.originBlock);
  // pool price when the push landed (Sync in the origin block, last one at or before the vault's trade)
  const trade = pts.find((p) => p.block === e.block && p.kind === "hold" && p.idx > e.idx - 4) ?? pts.find((p) => p.block === e.block);
  const pOrigin = [...pts].reverse().find((p) => p.block <= originBlock || (p.block === originBlock))?.P ?? NaN;
  const pushP = pts.filter((p) => p.block === originBlock && p.kind === "sync").pop()?.P ?? pOrigin;
  return {
    i: i + 1,
    t: ts(e.block),
    block: e.block,
    tx: txUrl(e.tx),
    weightBefore: wb,
    weightAfter: wa,
    oobBefore: Math.round(oob(wb)),
    oobAfter: Math.round(oob(wa)),
    holdOobAtPush: Math.round(oob(w0(hold0.h0, hold0.h1, pushP))),
    recoverS: +((e.block - originBlock) * BLOCK_S).toFixed(1),
    soldKusd: !a.sold0 ? null : num(a.amountIn),
    pushPrice: +pushP.toFixed(2),
    _trade: !!trade,
  };
});
const rec = perPush.map((p: any) => p.recoverS);
const drift = {
  n: perPush.length,
  inBandAfter: perPush.filter((p: any) => p.oobAfter === 0).length,
  pushedOut: perPush.filter((p: any) => p.oobBefore > 0).length,
  recoverMedianS: median(rec),
  recoverP95S: pctl(rec, 95),
  recoverMaxS: Math.max(...rec),
  recoverOver10S: perPush.filter((p: any) => p.recoverS > 10).map((p: any) => ({ i: p.i, s: p.recoverS, tx: txUrl(p.tx) })),
  oobBeforeMedian: median(perPush.map((p: any) => p.oobBefore)),
  oobBeforeMax: Math.max(...perPush.map((p: any) => p.oobBefore)),
  holdOobAtPushMedian: median(perPush.map((p: any) => p.holdOobAtPush)),
  holdOutOfBandPushes: perPush.filter((p: any) => p.holdOobAtPush > 0).length,
};

// Own price impact check: how much did the vault's own swap move the pool price? (answers "is the hold baseline fair?")
const vaultTxs = new Set(rebs.map((e: any) => e.tx));
let maxImpactBps = 0;
for (let i = 1; i < raw.sync.length; i++) {
  const s = raw.sync[i];
  if (!vaultTxs.has(s.tx)) continue;
  const prev = raw.sync[i - 1];
  const p0 = Number(prev.args.reserve0) / Number(prev.args.reserve1);
  const p1 = Number(s.args.reserve0) / Number(s.args.reserve1);
  maxImpactBps = Math.max(maxImpactBps, Math.abs(p1 / p0 - 1) * 1e4);
}

// ---- 2. value vs hold, net of fees and gas -------------------------------------------------------------------
const gasPerLoopEth = median(bench.map((r) => Number(r.kairos_base_charge_wei)).filter(Boolean)) / E18; // billed by the callback proxy, bench median
const benchGasSum = bench.reduce((s, r) => s + Number(r.kairos_base_charge_wei || 0), 0) / E18;
const benchBlocks = new Set(bench.map((r) => Number(r.callback_block)));
const rebBlocks = rebs.map((e: any) => e.block);
const inBench = rebBlocks.filter((b: number) => benchBlocks.has(b)).length;
const reactLoopLreact = Number(numbers.cost.kairosReactiveChargeWei) / E18;

let cumFeeKusd = 0;
let cumGasEth = 0;
const valueSeries = rebs.map((e: any, i: number) => {
  const a = e.args;
  const pt = [...pts].reverse().find((p) => p.block === e.block && p.kind === "hold")!;
  const P = pt.P;
  // fee paid on the swap input, in kUSD at the pool price
  cumFeeKusd += (a.sold0 ? num(a.amountIn) : num(a.amountIn) * P) * FEE;
  cumGasEth += benchBlocks.has(e.block) ? Number(bench.find((r) => Number(r.callback_block) === e.block)!.kairos_base_charge_wei) / E18 : gasPerLoopEth;
  const CL = clAt(e.block);
  const vk = (p: number) => pt.k[0] + pt.k[1] * p;
  const vh = (p: number) => hold0.h0 + hold0.h1 * p;
  return {
    i: i + 1,
    t: ts(e.block),
    block: e.block,
    pool: +P.toFixed(2),
    cl: +CL.toFixed(2),
    // % better (+) or worse (−) than holding the deposit, valued at that moment, after gas (swap fees are already inside the holdings)
    vsPool: +(((vk(P) - cumGasEth * P) / vh(P) - 1) * 100).toFixed(3),
    vsCl: +(((vk(CL) - cumGasEth * CL) / vh(CL) - 1) * 100).toFixed(3),
    gasEth: cumGasEth,
  };
});

// Final numbers at the snapshot, from the live balances (cross-check against the replay).
const hs = raw.headState;
const finalK: [number, number] = [num(hs.vaultKUSD), num(hs.vaultKETH)];
const replayK = pts.filter((p) => p.kind === "hold").pop()!.k;
const crossCheckOk = Math.abs(finalK[0] - replayK[0]) < 1e-6 * finalK[0] && Math.abs(finalK[1] - replayK[1]) < 1e-6 * finalK[1];
const V = (h: [number, number], P: number) => h[0] + h[1] * P;
const holdH: [number, number] = [hold0.h0, hold0.h1];
const view = (P: number) => {
  const vk = V(finalK, P), vh = V(holdH, P);
  const gasUsd = cumGasEth * P;
  return { price: P, depositValue: vh, vaultValue: vk, gasUsd, netVaultValue: vk - gasUsd, vsHoldPct: ((vk - gasUsd) / vh - 1) * 100, vsHoldGrossPct: (vk / vh - 1) * 100, deltaUsd: vk - gasUsd - vh };
};
const value = {
  deposit: hold0,
  finalHoldings: { kUSD: finalK[0], kETH: finalK[1] },
  crossCheckOk,
  rebalances: rebs.length,
  gasEthTotal: cumGasEth,
  gasEthPerLoop: gasPerLoopEth,
  gasBenchLoops: inBench,
  gasEstimatedLoops: rebs.length - inBench,
  lreactPerLoop: reactLoopLreact,
  lreactTotal: reactLoopLreact * rebs.length,
  reactUsd: 0.00173532, // CoinGecko, 2026-12-03 08:22 WAT. Only used to show what the Lasna side would cost on mainnet.
  feesKusdTotal: cumFeeKusd,
  pool: view(Pend),
  chainlink: view(CLend),
  tokenDelta: { kUSD: finalK[0] - hold0.h0, kETH: finalK[1] - hold0.h1 },
  // The same comparison if every swap were repriced with the keeper vault for reference
};

// Where the vault's edge comes from: the demo pool's price is moved by our own skewer ±8% around a fixed anchor.
const skews = raw.skewed.map((e: any) => ({ down: e.args.down, before: num(e.args.priceBefore) * 1, after: num(e.args.priceAfter) }));
const poolPrices = pts.map((p) => p.P);
const poolRange = { min: Math.min(...poolPrices), max: Math.max(...poolPrices), anchor: 3000 };

// ---- 3. modelled real-market backtest (NOT on-chain) ---------------------------------------------------------
// Same policy (50/50, ±150 bps band, 25% max trade, 0.3% fee) on the real Chainlink ETH/USD path over the same
// window, assuming a deep pool that tracks Chainlink (no price impact, no oracle lag) and the same per-loop gas.
function backtest(prices: number[], opts: { band: number; maxTrade: number; fee: number; gasUsdPerTrade: number }) {
  let usd = 50, eth = 50 / prices[0];
  const h0 = [usd, eth];
  let trades = 0, gas = 0, fees = 0, outHold = 0, outVault = 0, maxHold = 0, maxVault = 0;
  for (const P of prices) {
    const v = usd + eth * P;
    const w = (usd / v) * 1e4;
    const wh = (h0[0] / (h0[0] + h0[1] * P)) * 1e4;
    if (oob(wh) > 0) outHold++;
    if (oob(w) > 0) outVault++;
    maxHold = Math.max(maxHold, oob(wh)); maxVault = Math.max(maxVault, oob(w));
    if (Math.abs(w - TARGET) > opts.band) {
      let delta = (TARGET / 1e4) * v - usd; // usd to add (+: sell eth)
      const cap = opts.maxTrade * v;
      delta = Math.max(-cap, Math.min(cap, delta));
      if (delta > 0) { eth -= delta / P; usd += delta * (1 - opts.fee); fees += delta * opts.fee; }
      else { const spend = -delta; usd -= spend; eth += (spend * (1 - opts.fee)) / P; fees += spend * opts.fee; }
      trades++; gas += opts.gasUsdPerTrade;
    }
  }
  const P = prices[prices.length - 1];
  const vault = usd + eth * P - gas, hold = h0[0] + h0[1] * P;
  return { trades, feesUsd: fees, gasUsd: gas, vaultUsd: vault, holdUsd: hold, vsHoldPct: (vault / hold - 1) * 100, holdOutOfBandShare: outHold / prices.length, vaultOutOfBandShare: outVault / prices.length, holdMaxOobBps: maxHold, vaultMaxOobBps: maxVault, endWeightHoldBps: (h0[0] / (h0[0] + h0[1] * P)) * 1e4 };
}
const winAns = answers.filter((a) => a.block >= depositBlock && a.block <= raw.head);
const pr = winAns.map((a) => a.p);
const model = {
  note: "Modelled, not on-chain. Real Chainlink ETH/USD prices; the vault policy re-run in a spreadsheet-style simulation.",
  points: winAns.length,
  from: new Date(winAns[0].t * 1000).toISOString(),
  to: new Date(winAns[winAns.length - 1].t * 1000).toISOString(),
  priceStart: pr[0], priceEnd: pr[pr.length - 1], priceMin: Math.min(...pr), priceMax: Math.max(...pr),
  ethChangePct: (pr[pr.length - 1] / pr[0] - 1) * 100,
  gasUsdPerTrade: gasPerLoopEth * CLend,
  policy: backtest(pr, { band: BAND, maxTrade: 0.25, fee: FEE, gasUsdPerTrade: gasPerLoopEth * CLend }),
  noGasNoFee: backtest(pr, { band: BAND, maxTrade: 0.25, fee: 0, gasUsdPerTrade: 0 }),
  wideBand: backtest(pr, { band: 500, maxTrade: 0.25, fee: FEE, gasUsdPerTrade: gasPerLoopEth * CLend }),
};

// Real Chainlink path for the price chart, thinned to ~260 points (time, price).
const step = Math.max(1, Math.floor(winAns.length / 260));
const clSeries = winAns.filter((_, i) => i % step === 0 || i === winAns.length - 1).map((a) => [a.t, +a.p.toFixed(2)]);
const pushLedger = (() => {
  const answered = new Set(raw.vault.filter((e: any) => e.ev === "Rebalanced" || e.ev === "RebalanceSkipped").map((e: any) => e.args.originTx.toLowerCase()));
  const open = raw.skewed.filter((s: any) => !answered.has(s.tx.toLowerCase())).map((s: any) => ({ tx: txUrl(s.tx), block: s.block, utc: new Date(ts(s.block) * 1000).toISOString() }));
  return { pushes: raw.skewed.length, rebalanced: rebs.length, skippedInBand: raw.vault.filter((e: any) => e.ev === "RebalanceSkipped").length, noResponse: open };
})();

const out = {
  pushLedger,
  clSeries,
  meta: {
    snapshotBlock: raw.head,
    snapshotUtc: new Date(ts(raw.head) * 1000).toISOString(),
    depositBlock,
    depositUtc: new Date(ts(depositBlock) * 1000).toISOString(),
    vault: raw.deployments.vault,
    pair: raw.deployments.pair,
    skewer: raw.deployments.skewer,
    keeperVault: raw.deployments.keeperVault,
    chainlink: raw.chainlink,
    poolRange,
    skewCount: raw.skewed.length,
    skipped: raw.vault.filter((e: any) => e.ev === "RebalanceSkipped").length,
    policy: raw.vault.find((e: any) => e.ev === "PolicyUpdated").args.policy,
    maxVaultImpactBps: maxImpactBps,
    poolOverOracle: Pend / CLend,
  },
  driftWindow,
  driftSeries,
  drift,
  perPush: perPush.map(({ _trade, ...p }: any) => p),
  value,
  valueSeries,
  model,
};
writeFileSync(resolve(ROOT, "web/src/value/value.gen.json"), JSON.stringify(out));
console.log(JSON.stringify({ meta: out.meta, driftWindow, drift, value, model, bandWin: driftSeries.length }, null, 1));
