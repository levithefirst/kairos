/**
 * Kairos Pilot: fixed-policy twin (band 50, target 5000) = KairosVaultV3 + KairosReactiveV3 on its own tokens/pool,
 * subscribed to the SAME Chainlink aggregator as the Pilot reactive. Also tops up the Pilot reactive with lREACT.
 * Writes deployments/pilot.json under twin. Keys never printed. Usage: npx tsx scripts/pilot-twin-deploy.ts
 */
import { formatEther, getContractAddress, parseAbi, parseEther, type Address, type Hex } from "viem";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { artifact, LASNA_FEES, ROOT, writeJson } from "./lib/env.js";
import { CALLBACK_PROXY, explorer } from "../web/shared/chains.js";
import { v3Clients, CHAINLINK_ETH_USD_PROXY } from "./lib/v3.js";

const TWIN_VAULT_POLICY = { targetWeightBps: 5000, bandBps: 50, maxSlippageBps: 50, maxTradeBps: 2500, cooldownSec: 0, maxPriceAgeSec: 3600, maxDeviationBps: 200 } as const;
const TWIN_REACTIVE_POLICY = { targetWeightBps: 5000, bandBps: 50, cooldownSec: 0, pendingTimeoutSec: 120, maxPriceAgeSec: 3600, maxDeviationBps: 200, minTradeValue: parseEther("1") } as const;
const TOPUP = parseEther(process.env.PILOT_TOPUP || "2");
const TWIN_VALUE = parseEther(process.env.TWIN_VALUE || "1.5");

const tokenAbi = parseAbi(["function mint(address to, uint256 amount)", "function approve(address spender, uint256 amount) returns (bool)"]);
const feedAbi = parseAbi(["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)"]);
const proxyAbi = parseAbi(["function depositTo(address) payable"]);
const vaultAbi = parseAbi(["function deposit(uint256,uint256,uint256,address) returns (uint256,uint256,uint256)"]);

const { account, base, lasna, baseW, lasnaW } = v3Clients();
const me = account.address;
const path = resolve(ROOT, "deployments/pilot.json");
const st: any = JSON.parse(readFileSync(path, "utf8"));
const t: any = (st.twin ??= {});
const save = () => writeJson("deployments/pilot.json", st);

async function waitBase(hash: Hex, what: string) {
  const r = await base.waitForTransactionReceipt({ hash, pollingInterval: 250 });
  if (r.status !== "success") throw new Error(`${what} reverted: ${hash}`);
  console.log(`  ✓ ${what}  ${explorer.baseTx(hash)}`);
  (t.txs ??= {})[what] = hash;
  return r;
}
async function deployBase(file: string, name: string, args: unknown[], label = name): Promise<Address> {
  const a = artifact(file, name);
  const r = await waitBase(await baseW.deployContract({ abi: a.abi, bytecode: a.bytecode, args } as any), `deploy ${label}`);
  t.baseDeployBlock ??= Number(r.blockNumber);
  return r.contractAddress!;
}
const hasCode = async (c: any, a?: Address) => !!a && ((await c.getCode({ address: a })) ?? "0x") !== "0x";

async function main() {
  console.log(`Lasna ${formatEther(await lasna.getBalance({ address: me }))} lREACT`);
  if (!st.topups?.length) {
    const h = await lasnaW.sendTransaction({ to: st.reactive, value: TOPUP, ...LASNA_FEES } as any);
    await lasna.waitForTransactionReceipt({ hash: h });
    console.log(`  ✓ top up Pilot reactive ${formatEther(TOPUP)} lREACT ${explorer.lasnaTx(h)}`);
    st.topups = [{ tx: h, lreact: formatEther(TOPUP) }]; save();
  }
  const round = await base.readContract({ address: CHAINLINK_ETH_USD_PROXY, abi: feedAbi, functionName: "latestRoundData" });
  if (!(await hasCode(base, t.tETH))) { t.tETH = await deployBase("DemoToken.sol", "DemoToken", ["Kairos Twin Demo ETH", "tETH", me], "tETH"); save(); }
  if (!(await hasCode(base, t.tUSD))) { t.tUSD = await deployBase("DemoToken.sol", "DemoToken", ["Kairos Twin Demo USD", "tUSD", me], "tUSD"); save(); }
  if (!(await hasCode(base, t.pool))) { t.pool = await deployBase("OraclePool.sol", "OraclePool", [t.tETH, t.tUSD, CHAINLINK_ETH_USD_PROXY, 30n, 3600n], "twin OraclePool"); save(); }
  if (!t.poolSeeded) {
    await waitBase(await baseW.writeContract({ address: t.tETH, abi: tokenAbi, functionName: "mint", args: [t.pool, parseEther("200")] }), "mint pool tETH");
    await waitBase(await baseW.writeContract({ address: t.tUSD, abi: tokenAbi, functionName: "mint", args: [t.pool, parseEther("400000")] }), "mint pool tUSD");
    t.poolSeeded = true; save();
  }
  if (!t.reactivePredicted) {
    const nonce = await lasna.getTransactionCount({ address: me, blockTag: "pending" });
    t.lasnaNonce = nonce; t.reactivePredicted = getContractAddress({ from: me, nonce: BigInt(nonce) }); save();
  }
  if (!(await hasCode(base, t.vault))) { t.vault = await deployBase("KairosVaultV3.sol", "KairosVaultV3", [CALLBACK_PROXY, t.reactivePredicted, t.pool, TWIN_VAULT_POLICY], "twin KairosVaultV3"); save(); }
  if (!t.deposited) {
    const eth = parseEther("10"), usd = (eth * BigInt(round[1])) / 10n ** 8n;
    await waitBase(await baseW.writeContract({ address: t.tETH, abi: tokenAbi, functionName: "mint", args: [me, eth] }), "mint 10 tETH");
    await waitBase(await baseW.writeContract({ address: t.tUSD, abi: tokenAbi, functionName: "mint", args: [me, usd] }), "mint tUSD");
    await waitBase(await baseW.writeContract({ address: t.tETH, abi: tokenAbi, functionName: "approve", args: [t.vault, eth] }), "approve tETH");
    await waitBase(await baseW.writeContract({ address: t.tUSD, abi: tokenAbi, functionName: "approve", args: [t.vault, usd] }), "approve tUSD");
    await waitBase(await baseW.writeContract({ address: t.vault, abi: vaultAbi, functionName: "deposit", args: [eth, usd, 0n, me] }), "twin vault.deposit");
    t.deposited = true; t.initEth = eth.toString(); t.initUsd = usd.toString(); t.initAnswer = round[1].toString(); save();
  }
  if (!t.funded) {
    await waitBase(await baseW.writeContract({ address: CALLBACK_PROXY, abi: proxyAbi, functionName: "depositTo", args: [t.vault], value: parseEther("0.01") }), "proxy.depositTo(twin vault)");
    await waitBase(await baseW.sendTransaction({ to: t.vault, value: parseEther("0.005") }), "fund twin vault");
    t.funded = true; save();
  }
  if (!(await hasCode(lasna, t.reactive))) {
    const nonce = await lasna.getTransactionCount({ address: me, blockTag: "pending" });
    if (nonce !== t.lasnaNonce) throw new Error(`Lasna nonce ${nonce} != precomputed ${t.lasnaNonce}`);
    const a = artifact("KairosReactiveV3.sol", "KairosReactiveV3");
    const hash = await lasnaW.deployContract({
      abi: a.abi, bytecode: a.bytecode,
      args: [84532n, st.aggregator, t.vault, 8, TWIN_REACTIVE_POLICY, 600_000n, BigInt(t.initEth), BigInt(t.initUsd), BigInt(t.initAnswer)],
      value: TWIN_VALUE, nonce, gas: 3_000_000n, ...LASNA_FEES,
    } as any);
    const r = await lasna.waitForTransactionReceipt({ hash, pollingInterval: 500, timeout: 120_000 });
    if (r.status !== "success" || r.contractAddress!.toLowerCase() !== t.reactivePredicted.toLowerCase()) throw new Error(`twin reactive deploy failed ${hash}`);
    console.log(`  ✓ deploy twin KairosReactiveV3 ${explorer.lasnaTx(hash)}`);
    t.reactive = r.contractAddress; t.lasnaDeployBlock = Number(r.blockNumber); (t.txs ??= {})["deploy twin KairosReactiveV3"] = hash; save();
  }
  console.log("twin:", { tETH: t.tETH, tUSD: t.tUSD, pool: t.pool, vault: t.vault, reactive: t.reactive });
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
