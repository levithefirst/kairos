/**
 * Kairos Pilot backtest on REAL Chainlink ETH/USD rounds (Base mainnet aggregator, read via public RPC).
 * Policies replayed on the same price path with the vault's math (trade to target at the oracle price, 30 bps fee,
 * max 25% of value per trade):
 *   fixed   : band 50 / target 5000 (= the live twin; also the registry's fallback policy, so "fallback" = fixed)
 *   rule    : the agent's deterministic proxy (band = on-chain scorer, target 5000 + 20*drift, +/-500)
 *   ai      : real Gemini decisions every K rounds (cached in docs/data/pilot-backtest-ai-cache.json), passed through
 *             the same scorer cap and step caps the registry enforces; a failed call keeps the previous policy (counted).
 * Output: docs/data/pilot-backtest.json. Numbers are computed, not edited.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "dotenv";
import { createPublicClient, http, parseAbi, type Address } from "viem";
import { base } from "viem/chains";
import { ROOT } from "./lib/env.js";

const PROXY = "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70" as Address; // Chainlink ETH/USD, Base mainnet
const N = Number(process.env.ROUNDS || 1000);
const K = Number(process.env.AI_EVERY || 30);
const MAX_AI = Number(process.env.MAX_AI || 34);
const c = createPublicClient({ chain: base, transport: http("https://mainnet.base.org", { batch: { batchSize: 50 }, retryCount: 5 }) });
const abi = parseAbi(["function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)", "function getRoundData(uint80) view returns (uint80,int256,uint256,uint256,uint80)", "function description() view returns (string)"]);
const CACHE = resolve(ROOT, "docs/data/pilot-backtest-ai-cache.json");
const cache: Record<string, any> = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
const keys = existsSync("/workspace/multimodel/keys.env") ? parse(readFileSync("/workspace/multimodel/keys.env")) : {};
const GK = process.env.GEMINI_API_KEY || (keys as any).GEMINI_API_KEY || "";
const CFG = { minBand: 10, maxBand: 500, minTarget: 3000, maxTarget: 7000, maxBandStep: 100, maxTargetStep: 1000, tol: 0.5 };

function scorer(vol: number, drift: number) { // mirrors PilotScorer.sol (integer math)
  const v = Math.min(vol, 5000), d = Math.min(Math.abs(drift), 5000);
  const r = (x: number) => Math.max(0, x);
  const h1 = r(2 * v + 0.5 * d), h2 = r(v - d), h3 = r(-v + 20);
  const out = Math.trunc(Math.trunc(h1 + 0.5 * h2 + h3) + 25);
  return Math.max(CFG.minBand, Math.min(CFG.maxBand, out));
}
const capStep = (p: { band: number; target: number }, prev: { band: number; target: number }, s: number) => {
  let band = Math.max(Math.floor(s * (1 - CFG.tol)), Math.min(Math.floor(s * (1 + CFG.tol)), p.band));
  band = Math.max(CFG.minBand, Math.min(CFG.maxBand, band));
  band = Math.max(prev.band - CFG.maxBandStep, Math.min(prev.band + CFG.maxBandStep, band));
  let target = Math.max(CFG.minTarget, Math.min(CFG.maxTarget, p.target));
  target = Math.max(prev.target - CFG.maxTargetStep, Math.min(prev.target + CFG.maxTargetStep, target));
  return { band, target };
};

async function gemini(f: any, active: any) {
  const key = `${f.round}`;
  if (cache[key]) return cache[key];
  if (!GK) return null;
  const p = `You are the policy agent for Kairos, an on-chain ETH/USD rebalancing vault. Features: realized volatility EWMA = ${f.vol} bps per round; drift EWMA (signed trend) = ${f.drift} bps per round; ETH = $${f.price.toFixed(2)}. Current policy: band ${active.band} bps around target ETH weight ${active.target} bps. On-chain scorer recommends band ${f.s} bps (your band is capped to ${Math.floor(f.s * 0.5)}..${Math.floor(f.s * 1.5)}). Limits: band 10..500 (max change 100), target 3000..7000 (max change 1000). Goals: stay near target while avoiding fee-wasting rebalances in noise; tilt modestly toward persistent trend; revert to 5000 without trend. Reply ONLY JSON {"bandBps": int, "targetWeightBps": int, "confidence": number, "reasoning": string}`;
  for (const model of ["gemini-flash-lite-latest", "gemini-flash-latest"]) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": GK },
        body: JSON.stringify({ contents: [{ parts: [{ text: p }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.2 } }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) continue;
      const j: any = await res.json();
      const o = JSON.parse((j.candidates?.[0]?.content?.parts?.map((x: any) => x.text).join("") ?? "").match(/\{[\s\S]*\}/)![0]);
      const out = { band: Math.round(o.bandBps), target: Math.round(o.targetWeightBps), reasoning: String(o.reasoning).slice(0, 300), model };
      if (!Number.isFinite(out.band) || !Number.isFinite(out.target)) continue;
      cache[key] = out;
      writeFileSync(CACHE, JSON.stringify(cache, null, 1));
      return out;
    } catch {}
  }
  return null;
}

type Sim = { eth: number; usd: number; rebalances: number; fees: number; driftSum: number; policyChanges: number };
function step(s: Sim, price: number, pol: { band: number; target: number }) {
  const value = s.eth * price + s.usd;
  const w = (s.eth * price * 1e4) / value;
  if (Math.abs(w - pol.target) > pol.band) {
    let tradeUsd = Math.abs(w - pol.target) / 1e4 * value;
    tradeUsd = Math.min(tradeUsd, 0.25 * value);
    const fee = tradeUsd * 0.003;
    if (w > pol.target) { s.eth -= tradeUsd / price; s.usd += tradeUsd - fee; } else { s.usd -= tradeUsd; s.eth += (tradeUsd - fee) / price; }
    s.rebalances++; s.fees += fee;
  }
  const v2 = s.eth * price + s.usd;
  s.driftSum += Math.abs((s.eth * price * 1e4) / v2 - pol.target);
}

async function main() {
  const desc = await c.readContract({ address: PROXY, abi, functionName: "description" });
  const latest = await c.readContract({ address: PROXY, abi, functionName: "latestRoundData" });
  const ids: bigint[] = [];
  for (let i = 0; i < N; i++) ids.push(latest[0] - BigInt(i));
  const rows: { round: string; price: number; ts: number }[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const part = await Promise.all(ids.slice(i, i + 100).map((id) => c.readContract({ address: PROXY, abi, functionName: "getRoundData", args: [id] }).catch(() => null)));
    for (const r of part) if (r && r[1] > 0n) rows.push({ round: r[0].toString(), price: Number(r[1]) / 1e8, ts: Number(r[3]) });
  }
  rows.sort((a, b) => a.ts - b.ts);
  console.log(`${desc}: ${rows.length} rounds ${new Date(rows[0].ts * 1000).toISOString()} .. ${new Date(rows.at(-1)!.ts * 1000).toISOString()}`);

  const p0 = rows[0].price;
  const mk = (): Sim => ({ eth: 10, usd: 10 * p0, rebalances: 0, fees: 0, driftSum: 0, policyChanges: 0 });
  const sims = { fixed: mk(), rule: mk(), ai: mk() };
  let vol = 0, drift = 0, last = p0; // EWMA in 1/100 bps, alpha 0.3 (as KairosPilotReactive)
  const pol = { fixed: { band: 50, target: 5000 }, rule: { band: 50, target: 5000 }, ai: { band: 50, target: 5000 } };
  let aiCalls = 0, aiFailures = 0, aiCapped = 0, aiDiffersFromFixed = 0, aiDiffersFromRule = 0;
  const aiLog: any[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const move = Math.trunc(((r.price - last) * 1e4 * 100) / last);
    vol = Math.trunc((vol * 7000 + Math.abs(move) * 3000) / 1e4);
    drift = Math.trunc((drift * 7000 + move * 3000) / 1e4);
    last = r.price;
    const vb = Math.trunc(vol / 100), db = Math.trunc(drift / 100), s = scorer(vb, db);
    if (i % K === 0) {
      const ruleP = capStep({ band: s, target: 5000 + Math.max(-500, Math.min(500, db * 20)) }, pol.rule, s);
      if (ruleP.band !== pol.rule.band || ruleP.target !== pol.rule.target) sims.rule.policyChanges++;
      pol.rule = ruleP;
      if (aiCalls < MAX_AI) {
        aiCalls++;
        const o = await gemini({ round: r.round, vol: vb, drift: db, price: r.price, s }, pol.ai);
        if (!o) aiFailures++;
        else {
          const capped = capStep(o, pol.ai, s);
          if (capped.band !== o.band || capped.target !== o.target) aiCapped++;
          if (capped.band !== pol.ai.band || capped.target !== pol.ai.target) sims.ai.policyChanges++;
          pol.ai = capped;
          if (capped.band !== 50 || capped.target !== 5000) aiDiffersFromFixed++;
          if (capped.band !== ruleP.band || capped.target !== ruleP.target) aiDiffersFromRule++;
          aiLog.push({ round: r.round, ts: r.ts, volBps: vb, driftBps: db, scorerBand: s, raw: { band: o.band, target: o.target }, applied: capped, model: o.model, reasoning: o.reasoning });
        }
      }
    }
    for (const k of ["fixed", "rule", "ai"] as const) step(sims[k], r.price, pol[k]);
  }
  const pEnd = rows.at(-1)!.price;
  const hodl = 10 * pEnd + 10 * p0;
  const sum = (s: Sim) => {
    const value = s.eth * pEnd + s.usd;
    return { finalValueUsd: +value.toFixed(2), vsHodlBps: +(((value - hodl) / hodl) * 1e4).toFixed(2), rebalances: s.rebalances, feesUsd: +s.fees.toFixed(2), avgAbsDriftFromOwnTargetBps: +(s.driftSum / (rows.length - 1)).toFixed(1), policyChanges: s.policyChanges };
  };
  const coverage = aiLog.length ? { firstAiRound: aiLog[0].round, lastAiRound: aiLog.at(-1).round } : {};
  const out = {
    generatedAt: new Date().toISOString(),
    source: { feed: `${desc} Chainlink proxy ${PROXY} on Base mainnet (8453)`, rpc: "https://mainnet.base.org", rounds: rows.length, from: new Date(rows[0].ts * 1000).toISOString(), to: new Date(rows.at(-1)!.ts * 1000).toISOString(), firstRoundId: rows[0].round, lastRoundId: rows.at(-1)!.round, startPrice: p0, endPrice: pEnd },
    method: { start: "10 ETH + equal USD (50/50)", execution: "trade to target at the Chainlink price, 30 bps fee, max 25% of value per trade", features: "EWMA alpha 0.3 of |move| and signed move (as KairosPilotReactive)", aiCadence: `real Gemini call every ${K} rounds, max ${MAX_AI} calls, cached; scorer cap +/-50% and step caps applied as on-chain; failed call keeps previous policy`, fallbackNote: "the registry's fallback policy is band 50 / target 5000, identical to the fixed twin, so the fallback row equals fixed" },
    hodlUsd: +hodl.toFixed(2),
    results: { fixed: sum(sims.fixed), fallback: sum(sims.fixed), rule: sum(sims.rule), ai: sum(sims.ai) },
    ai: { calls: aiCalls, failures: aiFailures, cappedByChainRules: aiCapped, decisionsDifferingFromFixed: aiDiffersFromFixed, decisionsDifferingFromRule: aiDiffersFromRule, ...coverage, decisions: aiLog },
  };
  writeFileSync(resolve(ROOT, "docs/data/pilot-backtest.json"), JSON.stringify(out, null, 1));
  console.log(JSON.stringify({ source: out.source, results: out.results, ai: { ...out.ai, decisions: undefined } }, null, 1));
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
