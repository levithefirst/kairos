/**
 * Kairos Pilot deploy (Reactive Meets AI). Never reads/writes v2 or v3 state; own tokens, pool, vault, registry,
 * reactive. Idempotent: each step recorded in deployments/pilot.json. Keys are read into memory, never printed.
 * Usage: npx tsx scripts/pilot-deploy.ts
 */
import { formatEther, getContractAddress, parseAbi, parseEther, type Address, type Hex } from "viem";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "dotenv";
import { artifact, LASNA_FEES, ROOT, writeJson } from "./lib/env.js";
import { CALLBACK_PROXY, explorer } from "../web/shared/chains.js";
import { v3Clients, CHAINLINK_ETH_USD_PROXY } from "./lib/v3.js";

export const PILOT_STATE = resolve(ROOT, "deployments/pilot.json");
export const AGENT_ENV = process.env.KAIROS_AGENT_ENV || "/home/box/.secrets/kairos/agent.env";

export const PILOT_VAULT_POLICY = {
  targetWeightBps: 5000, bandBps: 50, maxSlippageBps: 50, maxTradeBps: 2500, cooldownSec: 0, maxPriceAgeSec: 3600, maxDeviationBps: 200,
} as const;
export const PILOT_CONFIG = {
  minBand: 10, maxBand: 500, minTarget: 3000, maxTarget: 7000, maxBandStep: 100, maxTargetStep: 1000,
  scorerTolBps: 5000, minIntervalSec: 60, vetoWindowSec: 60, agentTimeoutSec: 900, requestIntervalSec: 0,
} as const;
export const FALLBACK = { band: 50, target: 5000 } as const;
export const PILOT_GAS_LIMIT = 1_500_000n;

const VAULT_ETH = parseEther("10");
const tokenAbi = parseAbi(["function mint(address to, uint256 amount)", "function approve(address spender, uint256 amount) returns (bool)"]);
const feedAbi = parseAbi(["function aggregator() view returns (address)", "function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)"]);
const proxyAbi = parseAbi(["function depositTo(address) payable"]);
const vaultAbi = parseAbi(["function deposit(uint256,uint256,uint256,address) returns (uint256,uint256,uint256)", "function setRegistry(address)"]);

const { account, base, lasna, baseW, lasnaW } = v3Clients();
const me = account.address;
const st: any = existsSync(PILOT_STATE) ? JSON.parse(readFileSync(PILOT_STATE, "utf8")) : {};
const save = () => writeJson("deployments/pilot.json", st);
const agent = parse(readFileSync(AGENT_ENV)).AGENT_ADDRESS as Address;

async function waitBase(hash: Hex, what: string) {
  const r = await base.waitForTransactionReceipt({ hash, pollingInterval: 250 });
  if (r.status !== "success") throw new Error(`${what} reverted: ${hash}`);
  console.log(`  ✓ ${what}  ${explorer.baseTx(hash)}`);
  (st.txs ??= {})[what] = hash;
  return r;
}
async function deployBase(file: string, name: string, args: unknown[], label = name): Promise<Address> {
  const a = artifact(file, name);
  const hash = await baseW.deployContract({ abi: a.abi, bytecode: a.bytecode, args } as any);
  const r = await waitBase(hash, `deploy ${label}`);
  st.baseDeployBlock ??= Number(r.blockNumber);
  return r.contractAddress!;
}
async function hasCode(c: any, a?: Address) {
  if (!a) return false;
  const code = await c.getCode({ address: a });
  return !!code && code !== "0x";
}

async function main() {
  const [bBal, lBal] = await Promise.all([base.getBalance({ address: me }), lasna.getBalance({ address: me })]);
  console.log(`deployer ${me}\n  Base Sepolia ${formatEther(bBal)} ETH | Lasna ${formatEther(lBal)} lREACT | agent ${agent}`);
  const [agg, round] = await Promise.all([
    base.readContract({ address: CHAINLINK_ETH_USD_PROXY, abi: feedAbi, functionName: "aggregator" }),
    base.readContract({ address: CHAINLINK_ETH_USD_PROXY, abi: feedAbi, functionName: "latestRoundData" }),
  ]);
  st.feed = CHAINLINK_ETH_USD_PROXY; st.aggregator = agg; st.agent = agent;
  const answer = round[1];
  save();

  if (!(await hasCode(base, st.pETH))) { st.pETH = await deployBase("DemoToken.sol", "DemoToken", ["Kairos Pilot Demo ETH", "pETH", me], "pETH"); save(); }
  if (!(await hasCode(base, st.pUSD))) { st.pUSD = await deployBase("DemoToken.sol", "DemoToken", ["Kairos Pilot Demo USD", "pUSD", me], "pUSD"); save(); }
  if (!(await hasCode(base, st.pool))) { st.pool = await deployBase("OraclePool.sol", "OraclePool", [st.pETH, st.pUSD, CHAINLINK_ETH_USD_PROXY, 30n, 3600n]); save(); }
  if (!st.poolSeeded) {
    await waitBase(await baseW.writeContract({ address: st.pETH, abi: tokenAbi, functionName: "mint", args: [st.pool, parseEther("200")] }), "mint pool pETH");
    await waitBase(await baseW.writeContract({ address: st.pUSD, abi: tokenAbi, functionName: "mint", args: [st.pool, parseEther("400000")] }), "mint pool pUSD");
    st.poolSeeded = true; save();
  }
  if (!st.reactivePredicted) {
    const nonce = await lasna.getTransactionCount({ address: me, blockTag: "pending" });
    st.lasnaNonce = nonce; st.reactivePredicted = getContractAddress({ from: me, nonce: BigInt(nonce) }); save();
    console.log(`  reactive will deploy at ${st.reactivePredicted} (Lasna nonce ${nonce})`);
  }
  if (!(await hasCode(base, st.vault))) { st.vault = await deployBase("PilotVault.sol", "PilotVault", [CALLBACK_PROXY, st.reactivePredicted, st.pool, PILOT_VAULT_POLICY]); save(); }
  if (!(await hasCode(base, st.registry))) {
    st.registry = await deployBase("PolicyRegistry.sol", "PolicyRegistry", [CALLBACK_PROXY, st.reactivePredicted, st.vault, agent, PILOT_CONFIG, FALLBACK.band, FALLBACK.target]);
    save();
  }
  if (!st.registryWired) { await waitBase(await baseW.writeContract({ address: st.vault, abi: vaultAbi, functionName: "setRegistry", args: [st.registry] }), "vault.setRegistry"); st.registryWired = true; save(); }
  if (!st.deposited) {
    const usd = (VAULT_ETH * BigInt(answer)) / 10n ** 8n;
    await waitBase(await baseW.writeContract({ address: st.pETH, abi: tokenAbi, functionName: "mint", args: [me, VAULT_ETH] }), "mint 10 pETH");
    await waitBase(await baseW.writeContract({ address: st.pUSD, abi: tokenAbi, functionName: "mint", args: [me, usd] }), "mint pUSD");
    await waitBase(await baseW.writeContract({ address: st.pETH, abi: tokenAbi, functionName: "approve", args: [st.vault, VAULT_ETH] }), "approve pETH");
    await waitBase(await baseW.writeContract({ address: st.pUSD, abi: tokenAbi, functionName: "approve", args: [st.vault, usd] }), "approve pUSD");
    await waitBase(await baseW.writeContract({ address: st.vault, abi: vaultAbi, functionName: "deposit", args: [VAULT_ETH, usd, 0n, me] }), "vault.deposit");
    st.deposited = true; st.initAnswer = answer.toString(); save();
  }
  if (!st.funded) {
    await waitBase(await baseW.writeContract({ address: CALLBACK_PROXY, abi: proxyAbi, functionName: "depositTo", args: [st.registry], value: parseEther("0.01") }), "proxy.depositTo(registry)");
    await waitBase(await baseW.sendTransaction({ to: st.registry, value: parseEther("0.005") }), "fund registry");
    await waitBase(await baseW.sendTransaction({ to: agent, value: parseEther("0.003") }), "fund agent gas");
    st.funded = true; save();
  }
  if (!(await hasCode(lasna, st.reactive))) {
    const nonce = await lasna.getTransactionCount({ address: me, blockTag: "pending" });
    if (nonce !== st.lasnaNonce) throw new Error(`Lasna nonce ${nonce} != precomputed ${st.lasnaNonce}: abort`);
    const a = artifact("KairosPilotReactive.sol", "KairosPilotReactive");
    const hash = await lasnaW.deployContract({
      abi: a.abi, bytecode: a.bytecode,
      args: [84532n, agg, st.registry, PILOT_GAS_LIMIT, 3600, BigInt(st.initAnswer)],
      value: parseEther("2"), nonce, gas: 3_000_000n, ...LASNA_FEES,
    } as any);
    const r = await lasna.waitForTransactionReceipt({ hash, pollingInterval: 500, timeout: 120_000 });
    if (r.status !== "success") throw new Error(`deploy KairosPilotReactive reverted: ${hash}`);
    if (r.contractAddress!.toLowerCase() !== st.reactivePredicted.toLowerCase()) throw new Error(`reactive landed at ${r.contractAddress}`);
    console.log(`  ✓ deploy KairosPilotReactive  ${explorer.lasnaTx(hash)}`);
    st.reactive = r.contractAddress; st.lasnaDeployBlock = Number(r.blockNumber); (st.txs ??= {})["deploy KairosPilotReactive"] = hash; save();
  }
  console.log("\npilot deployed:");
  for (const k of ["pETH", "pUSD", "pool", "vault", "registry", "reactive", "agent"]) console.log(`  ${k.padEnd(9)} ${st[k]}`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
