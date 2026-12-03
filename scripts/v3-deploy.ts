/**
 * Kairos v3 deploy (Chainlink-priced vault). Sits NEXT TO v2: it never reads or writes deployments/state.json,
 * web/src/deployments.json or any v2 contract. Idempotent: each step is recorded in deployments/v3.json.
 *
 * Order: read Chainlink proxy → aggregator() (pinned) → v3 demo tokens → OraclePool (+ inventory)
 *        → precompute the Lasna reactive address → KairosVaultV3 (+ first deposit, callback reserve)
 *        → KairosReactiveV3 on Lasna at the precomputed address → write deployments/v3.json.
 *
 * The deployer key is read from KAIROS_DEPLOYER_ENV (default /home/box/.secrets/kairos/deployer.env) into memory.
 * It is never printed, logged or written anywhere.
 *
 * Usage: npx tsx scripts/v3-deploy.ts
 */
import { formatEther, getContractAddress, parseAbi, parseEther, type Address, type Hex } from "viem";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { artifact, LASNA_FEES, ROOT, writeJson } from "./lib/env.js";
import { CALLBACK_PROXY, explorer } from "../web/shared/chains.js";
import { v3Clients, loadV3, saveV3, CHAINLINK_ETH_USD_PROXY, V3_POLICY, V3_REACTIVE_POLICY, V3_GAS_LIMIT } from "./lib/v3.js";

const POOL_ETH = parseEther("200");
const POOL_USD = parseEther("400000");
const VAULT_ETH = parseEther("10");
const VAULT_RESERVE_DEPOSIT = parseEther("0.01");
const VAULT_BALANCE = parseEther("0.005");
const REACTIVE_VALUE = parseEther(process.env.REACTIVE_VALUE_LREACT || "2");

const tokenAbi = parseAbi([
  "function mint(address to, uint256 amount)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);
const feedAbi = parseAbi([
  "function aggregator() view returns (address)",
  "function decimals() view returns (uint8)",
  "function description() view returns (string)",
  "function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)",
]);
const proxyAbi = parseAbi(["function depositTo(address) payable"]);
const vaultAbi = parseAbi(["function deposit(uint256,uint256,uint256,address) returns (uint256,uint256,uint256)"]);

const { account, base, lasna, baseW, lasnaW } = v3Clients();
const me = account.address;
const st = loadV3();

async function waitBase(hash: Hex, what: string) {
  const r = await base.waitForTransactionReceipt({ hash, pollingInterval: 250 });
  if (r.status !== "success") throw new Error(`${what} reverted: ${hash}`);
  console.log(`  ✓ ${what}  ${explorer.baseTx(hash)}`);
  return r;
}

async function deployBase(file: string, name: string, args: unknown[], value = 0n): Promise<Address> {
  const a = artifact(file, name);
  const hash = await baseW.deployContract({ abi: a.abi, bytecode: a.bytecode, args, value } as any);
  const r = await waitBase(hash, `deploy ${name}`);
  st.txs ??= {};
  st.txs[name + (st.txs[name] ? "2" : "")] = hash;
  if (!st.baseDeployBlock) st.baseDeployBlock = Number(r.blockNumber);
  return r.contractAddress!;
}

async function hasCode(c: typeof base | typeof lasna, a?: Address) {
  if (!a) return false;
  const code = await c.getCode({ address: a });
  return !!code && code !== "0x";
}

async function main() {
  const [bBal, lBal] = await Promise.all([base.getBalance({ address: me }), lasna.getBalance({ address: me })]);
  console.log(`deployer ${me}\n  Base Sepolia ${formatEther(bBal)} ETH | Lasna ${formatEther(lBal)} lREACT`);
  if (bBal < parseEther("0.03")) throw new Error("need ≥ 0.03 Base Sepolia ETH");

  // 0. Chainlink: pin the aggregator behind the proxy (the aggregator emits AnswerUpdated; the proxy emits nothing)
  const [agg, dec, desc, round] = await Promise.all([
    base.readContract({ address: CHAINLINK_ETH_USD_PROXY, abi: feedAbi, functionName: "aggregator" }),
    base.readContract({ address: CHAINLINK_ETH_USD_PROXY, abi: feedAbi, functionName: "decimals" }),
    base.readContract({ address: CHAINLINK_ETH_USD_PROXY, abi: feedAbi, functionName: "description" }),
    base.readContract({ address: CHAINLINK_ETH_USD_PROXY, abi: feedAbi, functionName: "latestRoundData" }),
  ]);
  if (desc !== "ETH / USD" || dec !== 8) throw new Error(`unexpected feed ${desc} / ${dec}`);
  if (st.aggregator && st.aggregator.toLowerCase() !== agg.toLowerCase() && st.reactive) {
    throw new Error(`aggregator moved ${st.aggregator} → ${agg} after the reactive contract was deployed: redeploy it`);
  }
  st.feed = CHAINLINK_ETH_USD_PROXY;
  st.aggregator = agg;
  const answer = round[1];
  console.log(`  Chainlink ${desc}: proxy ${CHAINLINK_ETH_USD_PROXY} → aggregator ${agg}, answer ${Number(answer) / 1e8}`);
  saveV3(st);

  // 1. v3 demo tokens (v2's kETH/kUSD are not touched)
  if (!(await hasCode(base, st.k3ETH))) {
    st.k3ETH = await deployBase("DemoToken.sol", "DemoToken", ["Kairos v3 Demo ETH", "k3ETH", me]);
    saveV3(st);
  }
  if (!(await hasCode(base, st.k3USD))) {
    st.k3USD = await deployBase("DemoToken.sol", "DemoToken", ["Kairos v3 Demo USD", "k3USD", me]);
    saveV3(st);
  }

  // 2. oracle venue + inventory
  if (!(await hasCode(base, st.pool))) {
    st.pool = await deployBase("OraclePool.sol", "OraclePool", [st.k3ETH!, st.k3USD!, CHAINLINK_ETH_USD_PROXY, 30n, 3600n]);
    saveV3(st);
  }
  if (!st.poolSeeded) {
    await waitBase(await baseW.writeContract({ address: st.k3ETH!, abi: tokenAbi, functionName: "mint", args: [st.pool!, POOL_ETH] }), "mint 200 k3ETH to pool");
    await waitBase(await baseW.writeContract({ address: st.k3USD!, abi: tokenAbi, functionName: "mint", args: [st.pool!, POOL_USD] }), "mint 400,000 k3USD to pool");
    st.poolSeeded = true;
    saveV3(st);
  }

  // 3. precompute the reactive address from the deployer's Lasna nonce
  if (!st.reactivePredicted) {
    const nonce = await lasna.getTransactionCount({ address: me, blockTag: "pending" });
    st.lasnaNonce = nonce;
    st.reactivePredicted = getContractAddress({ from: me, nonce: BigInt(nonce) });
    console.log(`  reactive will deploy at ${st.reactivePredicted} (Lasna nonce ${nonce})`);
    saveV3(st);
  }

  // 4. vault, first deposit at the oracle price (50/50), callback reserve
  if (!(await hasCode(base, st.vault))) {
    st.vault = await deployBase("KairosVaultV3.sol", "KairosVaultV3", [CALLBACK_PROXY, st.reactivePredicted!, st.pool!, V3_POLICY]);
    saveV3(st);
  }
  if (!st.deposited) {
    const usd = (VAULT_ETH * BigInt(answer)) / 10n ** 8n;
    await waitBase(await baseW.writeContract({ address: st.k3ETH!, abi: tokenAbi, functionName: "mint", args: [me, VAULT_ETH] }), "mint 10 k3ETH");
    await waitBase(await baseW.writeContract({ address: st.k3USD!, abi: tokenAbi, functionName: "mint", args: [me, usd] }), `mint ${formatEther(usd)} k3USD`);
    await waitBase(await baseW.writeContract({ address: st.k3ETH!, abi: tokenAbi, functionName: "approve", args: [st.vault!, VAULT_ETH] }), "approve k3ETH");
    await waitBase(await baseW.writeContract({ address: st.k3USD!, abi: tokenAbi, functionName: "approve", args: [st.vault!, usd] }), "approve k3USD");
    await waitBase(await baseW.writeContract({ address: st.vault!, abi: vaultAbi, functionName: "deposit", args: [VAULT_ETH, usd, 0n, me] }), "vault.deposit (first shares)");
    st.deposited = true;
    st.initEth = VAULT_ETH.toString();
    st.initUsd = usd.toString();
    st.initAnswer = answer.toString();
    saveV3(st);
  }
  if (!st.vaultFunded) {
    await waitBase(await baseW.writeContract({ address: CALLBACK_PROXY, abi: proxyAbi, functionName: "depositTo", args: [st.vault!], value: VAULT_RESERVE_DEPOSIT }), "proxy.depositTo(vault) 0.01 ETH");
    await waitBase(await baseW.sendTransaction({ to: st.vault!, value: VAULT_BALANCE }), "fund vault balance 0.005 ETH");
    st.vaultFunded = true;
    saveV3(st);
  }

  // 5. KairosReactiveV3 on Lasna at the precomputed address
  if (!(await hasCode(lasna, st.reactive))) {
    const nonce = await lasna.getTransactionCount({ address: me, blockTag: "pending" });
    if (nonce !== st.lasnaNonce) throw new Error(`Lasna nonce ${nonce} != precomputed ${st.lasnaNonce}: abort`);
    if (lBal < REACTIVE_VALUE + parseEther("0.3")) throw new Error(`need ≥ ${formatEther(REACTIVE_VALUE + parseEther("0.3"))} lREACT`);
    const a = artifact("KairosReactiveV3.sol", "KairosReactiveV3");
    const hash = await lasnaW.deployContract({
      abi: a.abi,
      bytecode: a.bytecode,
      args: [84532n, agg, st.vault!, 8, V3_REACTIVE_POLICY, V3_GAS_LIMIT, BigInt(st.initEth!), BigInt(st.initUsd!), BigInt(st.initAnswer!)],
      value: REACTIVE_VALUE,
      nonce,
      gas: 3_000_000n,
      ...LASNA_FEES,
    } as any);
    const r = await lasna.waitForTransactionReceipt({ hash, pollingInterval: 500, timeout: 120_000 });
    if (r.status !== "success") throw new Error(`deploy KairosReactiveV3 reverted: ${hash}`);
    if (r.contractAddress!.toLowerCase() !== st.reactivePredicted!.toLowerCase()) {
      throw new Error(`reactive landed at ${r.contractAddress}, expected ${st.reactivePredicted}`);
    }
    console.log(`  ✓ deploy KairosReactiveV3  ${explorer.lasnaTx(hash)}`);
    st.reactive = r.contractAddress!;
    st.lasnaDeployBlock = Number(r.blockNumber);
    st.txs ??= {};
    st.txs.KairosReactiveV3 = hash;
    saveV3(st);
  }

  writeJson("deployments/v3.json", st);
  const gen = {
    chainlinkProxy: st.feed,
    chainlinkAggregator: st.aggregator,
    vault: st.vault,
    reactive: st.reactive,
    pool: st.pool,
    k3ETH: st.k3ETH,
    k3USD: st.k3USD,
    baseDeployBlock: st.baseDeployBlock,
  };
  const genPath = resolve(ROOT, "web/shared/v3.gen.ts");
  const src = readFileSync(genPath, "utf8").replace(/export const v3: V3Deployment \| null = .*;\n?$/s, `export const v3: V3Deployment | null = ${JSON.stringify(gen, null, 2)};\n`);
  writeFileSync(genPath, src);
  console.log("\nv3 deployed:");
  for (const k of ["feed", "aggregator", "k3ETH", "k3USD", "pool", "vault", "reactive"] as const) console.log(`  ${k.padEnd(10)} ${st[k]}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
