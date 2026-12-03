/**
 * Kairos Pilot agent. Triggered by PolicyRequested (emitted inside the Reactive callback on every Chainlink round),
 * it asks a model for {bandBps, targetWeightBps, confidence, reasoning} as strict JSON, validates it, signs an
 * EIP-712 PolicyUpdate with its own throwaway key and submits it. The registry enforces bounds/step/interval/replay,
 * caps the band with the on-chain PilotScorer network, and the owner can veto during the window.
 *
 * Model chain: Gemini (GEMINI_API_KEY) -> Mistral (MISTRAL_API_KEY) -> Kimi (MOONSHOT_API_KEY) -> deterministic rule
 * (flagged as modelId "rule-v1"). Keys are read from env or /workspace/multimodel/keys.env, never printed.
 *
 * Usage: npx tsx agent/pilot-agent.ts            (run forever)
 *        npx tsx agent/pilot-agent.ts --dry-run  (one synthetic decision, no tx)
 */
import { existsSync, readFileSync, appendFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "dotenv";
import { createWalletClient, http, keccak256, toHex, stringToHex, parseAbi, parseAbiItem, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "../web/shared/chains.js";
import { env, ROOT } from "../scripts/lib/env.js";
import { v3Reader } from "../scripts/lib/v3.js";

const DRY = process.argv.includes("--dry-run");
const st = JSON.parse(readFileSync(resolve(ROOT, "deployments/pilot.json"), "utf8"));
const REGISTRY = st.registry as Address;
const LOG = resolve(ROOT, "docs/data/pilot-decisions.jsonl");
mkdirSync(resolve(ROOT, "docs/data"), { recursive: true });

const keyFile = existsSync("/workspace/multimodel/keys.env") ? parse(readFileSync("/workspace/multimodel/keys.env")) : {};
const key = (n: string) => process.env[n] || (keyFile as any)[n] || "";
const agentEnv = parse(readFileSync(process.env.KAIROS_AGENT_ENV || "/home/box/.secrets/kairos/agent.env"));
const account = privateKeyToAccount(agentEnv.AGENT_PRIVATE_KEY as Hex);
const { base, baseLogs } = v3Reader();
const wallet = createWalletClient({ account, chain: baseSepolia, transport: http(env.baseRpc, { retryCount: 2 }) });

const abi = parseAbi([
  "function submitPolicy((uint64 requestId,uint64 nonce,uint16 bandBps,uint16 targetWeightBps,bytes32 reasoningHash,bytes32 modelId,uint64 deadline) u, bytes sig)",
  "function nextNonce() view returns (uint64)",
  "function currentRequestId() view returns (uint64)",
  "function requestOpen() view returns (bool)",
  "function activeBand() view returns (uint16)",
  "function activeTarget() view returns (uint16)",
  "function config() view returns (uint16,uint16,uint16,uint16,uint16,uint16,uint16,uint32,uint32,uint32,uint32)",
]);
const REQ = parseAbiItem(
  "event PolicyRequested(uint64 indexed requestId, uint256 volBps, int256 driftBps, uint16 scorerBandBps, int256 answer, uint16 activeBandBps, uint16 activeTargetBps)",
);

type Req = { requestId: bigint; volBps: number; driftBps: number; scorerBand: number; answer: number; activeBand: number; activeTarget: number };
type Cfg = { minBand: number; maxBand: number; minTarget: number; maxTarget: number; maxBandStep: number; maxTargetStep: number; tol: number };
type Decision = { bandBps: number; targetWeightBps: number; confidence: number; reasoning: string; model: string };

function prompt(r: Req, c: Cfg) {
  return `You are the policy agent for Kairos, an on-chain ETH/USD rebalancing vault on Base, driven by Reactive Network.
Every Chainlink ETH/USD round, the reactive contract computes features and asks you for the vault's policy.
Features (computed on-chain): realized volatility EWMA = ${r.volBps} bps per round; drift EWMA (signed trend) = ${r.driftBps} bps per round; ETH price = $${r.answer.toFixed(2)}.
Current policy: band ${r.activeBand} bps around target ETH weight ${r.activeTarget} bps (5000 = 50/50).
On-chain neural scorer recommends band ${r.scorerBand} bps; your band will be capped to ${Math.round(r.scorerBand * (1 - c.tol))}..${Math.round(r.scorerBand * (1 + c.tol))}.
Hard limits: band ${c.minBand}..${c.maxBand}, max change ${c.maxBandStep} per update; target ${c.minTarget}..${c.maxTarget}, max change ${c.maxTargetStep} per update.
Goals: keep the vault near its target while avoiding fee-wasting rebalances in noisy markets (wider band when volatility is noise), tilt the target modestly toward a persistent trend (positive drift -> more ETH), revert toward 5000 when there is no trend.
Reply with ONLY a JSON object: {"bandBps": int, "targetWeightBps": int, "confidence": number 0..1, "reasoning": "one or two sentences"}`;
}

function rule(r: Req, c: Cfg): Decision {
  const band = r.scorerBand;
  const tilt = Math.max(-500, Math.min(500, r.driftBps * 20));
  return { bandBps: band, targetWeightBps: 5000 + tilt, confidence: 0.5, reasoning: `rule-v1: band = scorer ${band}; target 5000 + 20*drift(${r.driftBps}) capped at +/-500.`, model: "rule-v1" };
}

function extractJson(t: string) {
  const m = t.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("no json");
  return JSON.parse(m[0]);
}

async function gemini(p: string, model: string): Promise<any> {
  const k = key("GEMINI_API_KEY");
  if (!k) throw new Error("no gemini key");
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": k },
    body: JSON.stringify({ contents: [{ parts: [{ text: p }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.2 } }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`${model} http ${res.status} ${(await res.text()).slice(0, 80).replace(/key=[^&\s]+/g, "key=***")}`);
  const j: any = await res.json();
  return extractJson(j.candidates?.[0]?.content?.parts?.map((x: any) => x.text).join("") ?? "");
}

async function openaiLike(url: string, k: string, model: string, p: string) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${k}` },
    body: JSON.stringify({ model, messages: [{ role: "user", content: p }], temperature: 0.2, response_format: { type: "json_object" } }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`${model} http ${res.status}`);
  const j: any = await res.json();
  return extractJson(j.choices?.[0]?.message?.content ?? "");
}

function valid(o: any, c: Cfg) {
  return o && Number.isInteger(o.bandBps) && Number.isInteger(o.targetWeightBps) && typeof o.reasoning === "string"
    && o.bandBps >= c.minBand && o.bandBps <= c.maxBand && o.targetWeightBps >= c.minTarget && o.targetWeightBps <= c.maxTarget;
}

async function decide(r: Req, c: Cfg): Promise<Decision> {
  const p = prompt(r, c);
  const tries: [string, () => Promise<any>][] = [
    ["gemini-flash-latest", () => gemini(p, "gemini-flash-latest")],
    ["gemini-2.5-flash", () => gemini(p, "gemini-2.5-flash")],
    ["gemini-flash-lite-latest", () => gemini(p, "gemini-flash-lite-latest")],
    ["mistral-small-latest", () => key("MISTRAL_API_KEY") ? openaiLike("https://api.mistral.ai/v1/chat/completions", key("MISTRAL_API_KEY"), "mistral-small-latest", p) : Promise.reject(new Error("no key"))],
    ["kimi-k2", () => key("MOONSHOT_API_KEY") ? openaiLike("https://api.moonshot.ai/v1/chat/completions", key("MOONSHOT_API_KEY"), "kimi-k2-0711-preview", p) : Promise.reject(new Error("no key"))],
  ];
  for (const [model, f] of tries) {
    try {
      const o = await f();
      o.bandBps = Math.round(Number(o.bandBps));
      o.targetWeightBps = Math.round(Number(o.targetWeightBps));
      if (valid(o, c)) return { ...o, model };
      console.log(`  ${model}: output out of hard bounds, next`);
    } catch (e: any) {
      console.log(`  ${model}: ${String(e?.message ?? e).slice(0, 80)}`);
    }
  }
  console.log("  ⚠ no model answered: deterministic rule (flagged rule-v1)");
  return rule(r, c);
}

/** The step cap is the contract's job too, but a proposal that would revert wastes the round, so clip here and log it. */
function clipStep(d: Decision, r: Req, c: Cfg) {
  const lo = Math.round(r.scorerBand * (1 - c.tol)), hi = Math.round(r.scorerBand * (1 + c.tol));
  const cappedBand = Math.max(lo, Math.min(hi, d.bandBps)); // what the on-chain scorer will do
  const band = Math.max(r.activeBand - c.maxBandStep, Math.min(r.activeBand + c.maxBandStep, cappedBand));
  const target = Math.max(r.activeTarget - c.maxTargetStep, Math.min(r.activeTarget + c.maxTargetStep, d.targetWeightBps));
  // Submit the model's raw band when it is within step after scorer capping, so the chain shows ScorerCapped.
  return { band: band === cappedBand ? d.bandBps : band, target };
}

async function cfg(): Promise<Cfg> {
  const x = await base.readContract({ address: REGISTRY, abi, functionName: "config" });
  return { minBand: x[0], maxBand: x[1], minTarget: x[2], maxTarget: x[3], maxBandStep: x[4], maxTargetStep: x[5], tol: x[6] / 10_000 };
}

async function handle(r: Req) {
  const c = await cfg();
  const d = await decide(r, c);
  const { band, target } = clipStep(d, r, c);
  const reasoning = JSON.stringify({ requestId: r.requestId.toString(), model: d.model, features: { volBps: r.volBps, driftBps: r.driftBps, scorerBand: r.scorerBand, answer: r.answer }, proposal: { bandBps: d.bandBps, targetWeightBps: d.targetWeightBps, confidence: d.confidence }, submitted: { band, target }, reasoning: d.reasoning });
  const reasoningHash = keccak256(stringToHex(reasoning));
  console.log(`  req #${r.requestId} ${d.model}: band ${d.bandBps}->${band}, target ${d.targetWeightBps}->${target} | ${d.reasoning.slice(0, 120)}`);
  if (DRY) return;
  const [open, cur, nonce] = await Promise.all([
    base.readContract({ address: REGISTRY, abi, functionName: "requestOpen" }),
    base.readContract({ address: REGISTRY, abi, functionName: "currentRequestId" }),
    base.readContract({ address: REGISTRY, abi, functionName: "nextNonce" }),
  ]);
  if (!open || cur !== r.requestId) return console.log(`  req #${r.requestId} no longer open, skip`);
  const u = { requestId: r.requestId, nonce, bandBps: band, targetWeightBps: target, reasoningHash, modelId: toHex(d.model, { size: 32 }), deadline: BigInt(Math.floor(Date.now() / 1000) + 600) };
  const sig = await account.signTypedData({
    domain: { name: "KairosPilot", version: "1", chainId: 84532, verifyingContract: REGISTRY },
    types: { PolicyUpdate: [
      { name: "requestId", type: "uint64" }, { name: "nonce", type: "uint64" }, { name: "bandBps", type: "uint16" }, { name: "targetWeightBps", type: "uint16" },
      { name: "reasoningHash", type: "bytes32" }, { name: "modelId", type: "bytes32" }, { name: "deadline", type: "uint64" },
    ] },
    primaryType: "PolicyUpdate",
    message: u,
  });
  try {
    const hash = await wallet.writeContract({ address: REGISTRY, abi, functionName: "submitPolicy", args: [u, sig] });
    const rc = await base.waitForTransactionReceipt({ hash, pollingInterval: 500 });
    console.log(`  ✓ submitPolicy ${rc.status} https://sepolia.basescan.org/tx/${hash}`);
    appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), tx: hash, status: rc.status, reasoningHash, ...JSON.parse(reasoning) }) + "\n");
  } catch (e: any) {
    console.log(`  ✗ submit failed: ${String(e?.shortMessage ?? e?.message ?? e).slice(0, 160)}`);
    appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), error: String(e?.shortMessage ?? e).slice(0, 160), reasoningHash, ...JSON.parse(reasoning) }) + "\n");
  }
}

async function main() {
  console.log(`agent ${account.address} registry ${REGISTRY} dry=${DRY}`);
  if (DRY) {
    return handle({ requestId: 0n, volBps: 12, driftBps: 4, scorerBand: 69, answer: 3150.12, activeBand: 50, activeTarget: 5000 });
  }
  let from = BigInt(st.baseDeployBlock);
  const seen = new Set<string>();
  for (;;) {
    try {
      const head = await baseLogs.getBlockNumber();
      for (let a = from; a <= head; a += 9_000n) {
        const b = a + 8_999n > head ? head : a + 8_999n;
        const logs = await baseLogs.getLogs({ address: REGISTRY, event: REQ, fromBlock: a, toBlock: b });
        for (const l of logs) {
          const id = l.args.requestId!.toString();
          if (seen.has(id)) continue;
          seen.add(id);
          await handle({
            requestId: l.args.requestId!, volBps: Number(l.args.volBps), driftBps: Number(l.args.driftBps), scorerBand: Number(l.args.scorerBandBps),
            answer: Number(l.args.answer) / 1e8, activeBand: Number(l.args.activeBandBps), activeTarget: Number(l.args.activeTargetBps),
          });
        }
      }
      from = head + 1n;
    } catch (e: any) {
      console.log(`poll error: ${String(e?.shortMessage ?? e?.message ?? e).slice(0, 120)}`);
    }
    await new Promise((r) => setTimeout(r, 4000));
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
