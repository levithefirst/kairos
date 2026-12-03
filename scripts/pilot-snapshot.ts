/** Writes web/public/pilot.json for the /pilot/ page: live policy + twin state (read now), evidence, loops, decisions, backtest summary. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseAbi, type Address } from "viem";
import { ROOT } from "./lib/env.js";
import { v3Reader } from "./lib/v3.js";

const st = JSON.parse(readFileSync(resolve(ROOT, "deployments/pilot.json"), "utf8"));
const jl = (p: string) => (existsSync(p) ? readFileSync(p, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const events = jl(resolve(ROOT, "docs/data/pilot-events.jsonl"));
const decisions = jl(resolve(ROOT, "docs/data/pilot-decisions.jsonl"));
const bt = existsSync(resolve(ROOT, "docs/data/pilot-backtest.json")) ? JSON.parse(readFileSync(resolve(ROOT, "docs/data/pilot-backtest.json"), "utf8")) : null;
const { base } = v3Reader();
const reg = parseAbi(["function activeBand() view returns (uint16)", "function activeTarget() view returns (uint16)", "function activations() view returns (uint256)", "function fallbacks() view returns (uint256)", "function vetoes() view returns (uint256)", "function currentRequestId() view returns (uint64)"]);
const vault = parseAbi(["function currentWeightBps() view returns (uint256)", "function rebalanceCount() view returns (uint256)", "function policy() view returns (uint16,uint16,uint16,uint16,uint32,uint32,uint16)"]);
const r = (address: Address, abi: any, functionName: string) => base.readContract({ address, abi, functionName }) as Promise<any>;

async function main() {
  const [ab, at, acts, fbs, vetoes, reqs, pw, prc, tw, trc, tp] = await Promise.all([
    r(st.registry, reg, "activeBand"), r(st.registry, reg, "activeTarget"), r(st.registry, reg, "activations"), r(st.registry, reg, "fallbacks"), r(st.registry, reg, "vetoes"), r(st.registry, reg, "currentRequestId"),
    r(st.vault, vault, "currentWeightBps"), r(st.vault, vault, "rebalanceCount"), r(st.twin.vault, vault, "currentWeightBps"), r(st.twin.vault, vault, "rebalanceCount"), r(st.twin.vault, vault, "policy"),
  ]);
  const activated = events.filter((e) => e.event === "PolicyActivated").map((e) => ({ tx: e.tx, block: e.block, requestId: Number(e.args.requestId), band: Number(e.args.bandBps), target: Number(e.args.targetWeightBps) }));
  const differing = activated.filter((a) => a.band !== 50 || a.target !== 5000); // twin and fallback are both 50/5000
  const out = {
    generatedAt: new Date().toISOString(),
    contracts: { registry: st.registry, vault: st.vault, reactive: st.reactive, pool: st.pool, agent: st.agent, twinVault: st.twin.vault, twinReactive: st.twin.reactive, aggregator: st.aggregator },
    live: {
      pilot: { band: Number(ab), target: Number(at), weightBps: Number(pw), rebalances: Number(prc), activations: Number(acts), fallbacks: Number(fbs), vetoes: Number(vetoes), requests: Number(reqs) },
      twin: { band: Number(tp[1]), target: Number(tp[0]), weightBps: Number(tw), rebalances: Number(trc) },
    },
    loops: { activated: activated.length, differingFromTwinAndFallback: differing.length, list: activated.slice(-25).reverse() },
    evidence: st.evidence ?? {},
    decisions: decisions.slice(-15).reverse().map((d) => ({ at: d.at, tx: d.tx, status: d.status, error: d.error, requestId: d.requestId, model: d.model, proposal: d.proposal, submitted: d.submitted, features: d.features, reasoning: d.reasoning })),
    backtest: bt ? { source: bt.source, method: bt.method, hodlUsd: bt.hodlUsd, results: bt.results, ai: { ...bt.ai, decisions: undefined } } : null,
  };
  writeFileSync(resolve(ROOT, "web/public/pilot.json"), JSON.stringify(out, null, 1));
  console.log(JSON.stringify({ live: out.live, loops: { activated: activated.length, differing: differing.length } }));
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
