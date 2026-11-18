/**
 * Kairos deploy orchestrator. Idempotent: every step records its result in deployments/state.json and is
 * skipped on re-run. Deploys forge-built artifacts (contracts/out) with viem.
 *
 * Order: tokens → v2 factory → pair + seed → precompute Lasna reactive address (deployer's Lasna nonce)
 *        → vault (callbackSender = precomputed) + first deposit + callback reserves → skewer (+ MINTER_ROLE)
 *        → faucet (+ MINTER_ROLE) → keeper-baseline vault (if KEEPER_ADDRESS)
 *        → KairosReactive on Lasna (must land at the precomputed address) → relayer gas → write outputs.
 *
 * Usage: npm run deploy            (needs ≥ 0.1 Base Sepolia ETH and ≥ 3 lREACT on the deployer)
 */
import { formatEther, getContractAddress, parseEther, type Address, type Hex } from "viem";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { artifact, clients, env, loadState, saveState, writeJson, ROOT, LASNA_FEES, type State } from "./lib/env.js";
import { erc20Abi, factoryAbi, pairAbi, payableServiceAbi, vaultAbi } from "../web/shared/abi.js";
import { CALLBACK_PROXY, SYSTEM_CONTRACT, BASE_SEPOLIA_ID, LASNA_ID, explorer } from "../web/shared/chains.js";

const POOL_ETH = parseEther("1000");
const POOL_USD = parseEther("3000000"); // 3,000 kUSD per kETH
const VAULT_ETH = parseEther("10");
const VAULT_USD = parseEther("30000");
const VAULT_RESERVE_DEPOSIT = parseEther("0.01"); // proxy depositTo(vault)
const VAULT_BALANCE = parseEther("0.01"); // vault's own balance, settled by pay()/coverDebt()
const REACTIVE_VALUE = parseEther(process.env.REACTIVE_VALUE_LREACT || "2");
const RELAYER_GAS = parseEther("0.02");
const CALLBACK_GAS_LIMIT = 600_000n;

const { account, base, lasna, baseW, lasnaW } = clients();
const st: State = loadState();
const me = account.address;

async function waitBase(hash: Hex, what: string) {
  const r = await base.waitForTransactionReceipt({ hash, pollingInterval: 250 });
  if (r.status !== "success") throw new Error(`${what} reverted: ${hash}`);
  console.log(`  ✓ ${what}  ${explorer.baseTx(hash)}`);
  return r;
}

async function waitLasna(hash: Hex, what: string) {
  const r = await lasna.waitForTransactionReceipt({ hash, pollingInterval: 500, timeout: 120_000 });
  if (r.status !== "success") throw new Error(`${what} reverted: ${hash}`);
  console.log(`  ✓ ${what}  ${explorer.lasnaTx(hash)}`);
  return r;
}

async function deployBase(file: string, name: string, args: unknown[], value = 0n): Promise<Address> {
  const a = artifact(file, name);
  const hash = await baseW.deployContract({ abi: a.abi, bytecode: a.bytecode, args, value } as any);
  const r = await waitBase(hash, `deploy ${name}`);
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
  if (bBal < parseEther("0.06")) throw new Error("need ≥ 0.06 Base Sepolia ETH (see docs/HANDOFF.md §Funding)");

  // 1. tokens
  if (!(await hasCode(base, st.kETH))) {
    st.kETH = await deployBase("DemoToken.sol", "DemoToken", ["Kairos Demo ETH", "kETH", me]);
    saveState(st);
  }
  if (!(await hasCode(base, st.kUSD))) {
    st.kUSD = await deployBase("DemoToken.sol", "DemoToken", ["Kairos Demo USD", "kUSD", me]);
    saveState(st);
  }

  // 2. canonical Uniswap V2 factory (unmodified v2-core, 0.5.16)
  if (!(await hasCode(base, st.factory))) {
    st.factory = await deployBase("UniswapV2Factory.sol", "UniswapV2Factory", [me]);
    saveState(st);
  }

  // 3. pair + seed liquidity
  if (!st.pair) {
    let pair = (await base.readContract({
      address: st.factory!, abi: factoryAbi, functionName: "getPair", args: [st.kETH!, st.kUSD!],
    })) as Address;
    if (pair === "0x0000000000000000000000000000000000000000") {
      const h = await baseW.writeContract({
        address: st.factory!, abi: factoryAbi, functionName: "createPair", args: [st.kETH!, st.kUSD!],
      });
      await waitBase(h, "createPair");
      pair = (await base.readContract({
        address: st.factory!, abi: factoryAbi, functionName: "getPair", args: [st.kETH!, st.kUSD!],
      })) as Address;
    }
    st.pair = pair;
    const t0 = (await base.readContract({ address: pair, abi: pairAbi, functionName: "token0" })) as Address;
    st.ethIsToken0 = t0.toLowerCase() === st.kETH!.toLowerCase();
    saveState(st);
  }
  if (!st.seeded) {
    const [r0] = (await base.readContract({ address: st.pair!, abi: pairAbi, functionName: "getReserves" })) as any;
    if (r0 === 0n) {
      await waitBase(await baseW.writeContract({ address: st.kETH!, abi: erc20Abi, functionName: "mint", args: [st.pair!, POOL_ETH] }), "mint kETH to pair");
      await waitBase(await baseW.writeContract({ address: st.kUSD!, abi: erc20Abi, functionName: "mint", args: [st.pair!, POOL_USD] }), "mint kUSD to pair");
      await waitBase(await baseW.writeContract({ address: st.pair!, abi: pairAbi, functionName: "mint", args: [me] }), "pair.mint (seed 1,000 kETH / 3,000,000 kUSD)");
    }
    st.seeded = true;
    saveState(st);
  }

  // 4. precompute KairosReactive's Lasna address from the deployer's Lasna nonce
  if (!st.reactive) {
    const nonce = await lasna.getTransactionCount({ address: me, blockTag: "pending" });
    if (st.lasnaNonce !== undefined && st.lasnaNonce !== nonce && st.vault) {
      throw new Error(
        `Lasna nonce moved (${st.lasnaNonce} → ${nonce}) after the vault was deployed with a precomputed sender. ` +
          "Redeploy the vault: delete vault/deposited/vaultFunded/reactivePredicted/lasnaNonce from deployments/state.json.",
      );
    }
    st.lasnaNonce = nonce;
    st.reactivePredicted = getContractAddress({ from: me, nonce: BigInt(nonce) });
    saveState(st);
    console.log(`  reactive will deploy at ${st.reactivePredicted} (Lasna nonce ${nonce})`);
  }

  const amt = (eth: bigint, usd: bigint) => (st.ethIsToken0 ? [eth, usd] : [usd, eth]) as [bigint, bigint];
  // Seed each vault at exactly 50/50 at the LIVE pool price (the pool is rarely at its 3,000 anchor), so a fresh
  // vault starts in band instead of rebalancing on its first block.
  const usdAtSpot = async (eth: bigint) => {
    const [r0, r1] = (await base.readContract({ address: st.pair!, abi: pairAbi, functionName: "getReserves" })) as readonly [bigint, bigint, number];
    const [rEth, rUsd] = st.ethIsToken0 ? [r0, r1] : [r1, r0];
    return (eth * rUsd) / rEth;
  };

  // 5. vault
  if (!(await hasCode(base, st.vault))) {
    st.vault = await deployBase("KairosVault.sol", "KairosVault", [
      CALLBACK_PROXY,
      st.reactivePredicted!,
      st.pair!,
      { targetWeightBps: 5000, bandBps: 150, maxSlippageBps: 100, maxTradeBps: 2500, cooldownSec: 3 },
    ]);
    saveState(st);
  }
  if (!st.deposited) {
    const vaultUsd = st.seeded && st.previous ? await usdAtSpot(VAULT_ETH) : VAULT_USD;
    await waitBase(await baseW.writeContract({ address: st.kETH!, abi: erc20Abi, functionName: "mint", args: [me, VAULT_ETH] }), "mint 10 kETH");
    await waitBase(await baseW.writeContract({ address: st.kUSD!, abi: erc20Abi, functionName: "mint", args: [me, vaultUsd] }), `mint ${formatEther(vaultUsd)} kUSD`);
    await waitBase(await baseW.writeContract({ address: st.kETH!, abi: erc20Abi, functionName: "approve", args: [st.vault!, VAULT_ETH] }), "approve kETH");
    await waitBase(await baseW.writeContract({ address: st.kUSD!, abi: erc20Abi, functionName: "approve", args: [st.vault!, vaultUsd] }), "approve kUSD");
    const [a0, a1] = amt(VAULT_ETH, vaultUsd);
    await waitBase(await baseW.writeContract({ address: st.vault!, abi: vaultAbi, functionName: "deposit", args: [a0, a1, 0n, me] }), `vault.deposit (10 kETH + ${formatEther(vaultUsd)} kUSD at spot, first shares)`);
    st.deposited = true;
    saveState(st);
  }
  if (!st.vaultFunded) {
    await waitBase(await baseW.writeContract({ address: CALLBACK_PROXY, abi: payableServiceAbi, functionName: "depositTo", args: [st.vault!], value: VAULT_RESERVE_DEPOSIT }), "proxy.depositTo(vault) 0.01 ETH");
    await waitBase(await baseW.sendTransaction({ to: st.vault!, value: VAULT_BALANCE }), "fund vault balance 0.01 ETH");
    st.vaultFunded = true;
    saveState(st);
  }

  // 6. skewer + minter roles
  if (!(await hasCode(base, st.skewer))) {
    st.skewer = await deployBase("KairosSkewer.sol", "KairosSkewer", [st.pair!, st.kETH!, st.kUSD!, 800n, 10n]);
    saveState(st);
  }
  if (!st.minterGranted) {
    const role = (await base.readContract({ address: st.kETH!, abi: erc20Abi, functionName: "MINTER_ROLE" })) as Hex;
    for (const t of [st.kETH!, st.kUSD!]) {
      const has = await base.readContract({ address: t, abi: erc20Abi, functionName: "hasRole", args: [role, st.skewer!] });
      if (!has) await waitBase(await baseW.writeContract({ address: t, abi: erc20Abi, functionName: "grantRole", args: [role, st.skewer!] }), "grant MINTER_ROLE to skewer");
    }
    st.minterGranted = true;
    saveState(st);
  }

  // 6b. public demo-token faucet (so anyone can try a deposit)
  if (!(await hasCode(base, st.faucet))) {
    st.faucet = await deployBase("KairosFaucet.sol", "KairosFaucet", [st.kETH!, st.kUSD!]);
    saveState(st);
  }
  if (!st.faucetMinter) {
    const role = (await base.readContract({ address: st.kETH!, abi: erc20Abi, functionName: "MINTER_ROLE" })) as Hex;
    for (const t of [st.kETH!, st.kUSD!]) {
      const has = await base.readContract({ address: t, abi: erc20Abi, functionName: "hasRole", args: [role, st.faucet!] });
      if (!has) await waitBase(await baseW.writeContract({ address: t, abi: erc20Abi, functionName: "grantRole", args: [role, st.faucet!] }), "grant MINTER_ROLE to faucet");
    }
    st.faucetMinter = true;
    saveState(st);
  }

  // 6c. keeper-bot baseline: the same vault code, triggered by an allowlisted keeper EOA (scripts/keeper.ts)
  if (env.keeper) {
    if (!(await hasCode(base, st.keeperVault))) {
      st.keeperVault = await deployBase("KeeperVault.sol", "KeeperVault", [
        st.pair!,
        { targetWeightBps: 5000, bandBps: 150, maxSlippageBps: 100, maxTradeBps: 2500, cooldownSec: 3 },
        env.keeper,
      ]);
      saveState(st);
    }
    if (!st.keeperDeposited) {
      const kUsd = await usdAtSpot(VAULT_ETH);
      await waitBase(await baseW.writeContract({ address: st.kETH!, abi: erc20Abi, functionName: "mint", args: [me, VAULT_ETH] }), "mint 10 kETH (keeper vault)");
      await waitBase(await baseW.writeContract({ address: st.kUSD!, abi: erc20Abi, functionName: "mint", args: [me, kUsd] }), `mint ${formatEther(kUsd)} kUSD (keeper vault)`);
      await waitBase(await baseW.writeContract({ address: st.kETH!, abi: erc20Abi, functionName: "approve", args: [st.keeperVault!, VAULT_ETH] }), "approve kETH");
      await waitBase(await baseW.writeContract({ address: st.kUSD!, abi: erc20Abi, functionName: "approve", args: [st.keeperVault!, kUsd] }), "approve kUSD");
      const [k0, k1] = amt(VAULT_ETH, kUsd);
      await waitBase(await baseW.writeContract({ address: st.keeperVault!, abi: vaultAbi, functionName: "deposit", args: [k0, k1, 0n, me] }), `keeperVault.deposit (10 kETH + ${formatEther(kUsd)} kUSD at spot)`);
      st.keeperDeposited = true;
      saveState(st);
    }
    if (!st.keeperFunded) {
      const kb = await base.getBalance({ address: env.keeper });
      if (kb < parseEther("0.005")) await waitBase(await baseW.sendTransaction({ to: env.keeper, value: parseEther("0.01") }), `fund keeper ${env.keeper} 0.01 ETH`);
      st.keeperFunded = true;
      saveState(st);
    }
  }

  // 7. KairosReactive on Lasna, at exactly the precomputed address
  if (!(await hasCode(lasna, st.reactive))) {
    const nonce = await lasna.getTransactionCount({ address: me, blockTag: "pending" });
    if (nonce !== st.lasnaNonce) throw new Error(`Lasna nonce ${nonce} != precomputed ${st.lasnaNonce}: abort (see step 4)`);
    const lb = await lasna.getBalance({ address: me });
    if (lb < REACTIVE_VALUE + parseEther("0.5")) {
      throw new Error(`need ≥ ${formatEther(REACTIVE_VALUE + parseEther("0.5"))} lREACT on Lasna (have ${formatEther(lb)}): run scripts/faucet-lreact.sh`);
    }
    const [b0, b1] = await Promise.all([
      base.readContract({ address: st.ethIsToken0 ? st.kETH! : st.kUSD!, abi: erc20Abi, functionName: "balanceOf", args: [st.vault!] }),
      base.readContract({ address: st.ethIsToken0 ? st.kUSD! : st.kETH!, abi: erc20Abi, functionName: "balanceOf", args: [st.vault!] }),
    ]);
    // Dust gate ≈ 10 kUSD of value, in token1 units.
    const minTradeValue = st.ethIsToken0 ? parseEther("10") : parseEther("0.0033");
    const a = artifact("KairosReactive.sol", "KairosReactive");
    const hash = await lasnaW.deployContract({
      abi: a.abi,
      bytecode: a.bytecode,
      args: [
        BigInt(BASE_SEPOLIA_ID),
        st.pair!,
        st.vault!,
        { targetWeightBps: 5000, bandBps: 150, cooldownSec: 3, pendingTimeoutSec: 20, minTradeValue },
        CALLBACK_GAS_LIMIT,
        b0,
        b1,
      ],
      value: REACTIVE_VALUE,
      nonce,
      ...LASNA_FEES,
    } as any);
    const r = await waitLasna(hash, "deploy KairosReactive");
    if (r.contractAddress!.toLowerCase() !== st.reactivePredicted!.toLowerCase()) {
      throw new Error(`reactive landed at ${r.contractAddress}, expected ${st.reactivePredicted}`);
    }
    st.reactive = r.contractAddress!;
    st.lasnaDeployBlock = Number(r.blockNumber);
    saveState(st);
  }
  const sender = await base.readContract({ address: st.vault!, abi: vaultAbi, functionName: "_CALLBACK_SENDER" });
  if ((sender as string).toLowerCase() !== st.reactive!.toLowerCase()) throw new Error("vault callback sender != reactive");
  console.log(`  ✓ vault._CALLBACK_SENDER == KairosReactive (${st.reactive})`);

  // 8. relayer gas (guest demo button)
  if (env.relayer && !st.relayerFunded) {
    const rb = await base.getBalance({ address: env.relayer });
    if (rb < parseEther("0.01")) {
      await waitBase(await baseW.sendTransaction({ to: env.relayer, value: RELAYER_GAS }), `fund relayer ${env.relayer} 0.02 ETH`);
    }
    st.relayerFunded = true;
    saveState(st);
  }

  // 9. outputs
  const d = {
    baseSepolia: {
      chainId: BASE_SEPOLIA_ID,
      kETH: st.kETH, kUSD: st.kUSD, factory: st.factory, pair: st.pair, vault: st.vault, skewer: st.skewer,
      ethIsToken0: st.ethIsToken0, deployBlock: st.baseDeployBlock,
      faucet: st.faucet, keeperVault: st.keeperVault,
    },
    lasna: { chainId: LASNA_ID, reactive: st.reactive, deployBlock: st.lasnaDeployBlock, system: SYSTEM_CONTRACT },
    callbackProxy: CALLBACK_PROXY,
    deployer: me,
    relayer: env.relayer || undefined,
    keeper: env.keeper || undefined,
    version: 2,
    previous: st.previous,
  };
  writeJson("deployments/base-sepolia.json", { ...d.baseSepolia, callbackProxy: CALLBACK_PROXY });
  writeJson("deployments/lasna.json", d.lasna);
  writeJson("web/src/deployments.json", d);
  writeFileSync(
    resolve(ROOT, "web/shared/deployments.gen.ts"),
    `// GENERATED by scripts/deploy.ts. Do not edit by hand.\nimport type { Deployments } from "./loops.js";\nexport const deployments: Deployments | null = ${JSON.stringify(d, null, 2)};\n`,
  );

  const [b2, l2] = await Promise.all([base.getBalance({ address: me }), lasna.getBalance({ address: me })]);
  st.gasSpent = { base: formatEther(bBal - b2), lasna: formatEther(lBal - l2) };
  saveState(st);
  console.log(`\ndone. spent ${st.gasSpent.base} ETH (incl. reserves/relayer) and ${st.gasSpent.lasna} lREACT this run.`);
  console.log("next: npm run test:loop -- --runs 1   then   bash scripts/verify.sh");
}

main().catch((e) => {
  console.error("deploy failed:", e.shortMessage || e.message || e);
  process.exit(1);
});
