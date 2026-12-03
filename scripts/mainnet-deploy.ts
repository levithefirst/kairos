/**
 * Kairos MAINNET MIRROR (real money): Base 8453 vault on the Uniswap V2 WETH/USDC pair + reactive contract on
 * Reactive mainnet 1597. Step-by-step and idempotent; state in docs/data/mainnet-state.<chain>.json (no secrets).
 *
 *   npx tsx scripts/mainnet-deploy.ts <step> [--chain base|arbitrum]
 *   steps: plan | buy | bridge-react | vault | reactive | fund | status
 *
 * The deployer key is read from $KAIROS_DEPLOYER_ENV (default /home/box/.secrets/kairos/deployer.env) into memory
 * only. Every send goes to: the canonical Uniswap V2 Router02, WETH, our own contracts, the Reactive callback
 * proxy, or the official Reactive Token Portal (Base side). Every swap carries a minimum output.
 * Set MAINNET_RPC_OVERRIDE to an anvil fork URL to dry-run the exact same transactions.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient, createWalletClient, defineChain, http, formatEther, formatUnits, parseEther, getContractAddress,
  parseAbi, type Address, type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base as baseChain, arbitrum as arbChain } from "viem/chains";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const step = process.argv[2] || "plan";
const chainName = (process.argv.includes("--chain") ? process.argv[process.argv.indexOf("--chain") + 1] : "base") as
  | "base" | "arbitrum";

const NET = {
  base: {
    chain: baseChain, id: 8453, rpc: "https://mainnet.base.org",
    weth: "0x4200000000000000000000000000000000000006" as Address,
    usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as Address,
    pair: "0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C" as Address,
    proxy: "0xCc780DdE33f56f55dE778D42c930959374a4a068" as Address,
  },
  arbitrum: {
    chain: arbChain, id: 42161, rpc: "https://arb1.arbitrum.io/rpc",
    weth: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1" as Address,
    usdc: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831" as Address,
    pair: "0xF64Dfe17C8b87F012FCf50FbDA1D62bfA148366a" as Address,
    proxy: "0xaee8d2deBaB5bE353bfec167C58a549923892e11" as Address,
  },
}[chainName];
const ROUTER = "0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24" as Address; // Uniswap V2 Router02 (Base + Arbitrum)
const WREACT = "0xedacc73ae9f73235934f72a43388404e4a2c4a24" as Address; // wrapped REACT on Base (Token Portal docs)
const PORTAL = "0xe68ead313a33a78e0b00e25ae22800d4455cd5c8" as Address; // Token Portal, Base side (docs)

// ---- sizes (ETH ≈ $1,571 on 3 Dec 2026) ----
const SEED_ETH_PER_SIDE = parseEther(process.env.SEED_ETH_PER_SIDE || "0.00127"); // ≈ $2 WETH + ≈ $2 USDC
const REACT_BUY_ETH = parseEther(process.env.REACT_BUY_ETH || "0.00006"); // ≈ $0.09 → ≈ 30 REACT
const PROXY_RESERVE = parseEther(process.env.PROXY_RESERVE || "0.0002"); // callback fees, ≈ $0.31
const VAULT_BALANCE = parseEther(process.env.VAULT_BALANCE || "0.0001"); // vault's own balance for pay(), ≈ $0.16
const REACTIVE_VALUE = parseEther(process.env.REACTIVE_VALUE || "10"); // REACT sent with the reactive deploy
const MIN_KEEP_ETH = parseEther(process.env.MIN_KEEP_ETH || "0.0040"); // never go below this (≈ $6.3)

// Band from 24 h of real Sync history (scripts: docs/MAINNET.md): Base pair ≈ 254 Syncs/day → 2 bps ≈ 30–45
// rebalances/day; the Arbitrum pair is noisier (≈ 670 Syncs/day) → 8 bps ≈ 44/day keeps callback fees ≈ $0.45/day.
const BAND = Number(process.env.BAND_BPS || (chainName === "arbitrum" ? 8 : 2));
export const POLICY = { targetWeightBps: 5000, bandBps: BAND, maxSlippageBps: 50, maxTradeBps: 5000, cooldownSec: 30 };
export const GATES = { cooldownSec: 30, pendingTimeoutSec: 300, minTradeValue: 100n /* 0.0001 USDC */ };
const CALLBACK_GAS_LIMIT = 700_000n; // proxy overhead eats ~80k of it; 400k starved the vault

const reactiveChain = defineChain({
  id: 1597, name: "Reactive Mainnet", nativeCurrency: { name: "REACT", symbol: "REACT", decimals: 18 },
  rpcUrls: { default: { http: ["https://mainnet-rpc.rnk.dev/"] } },
});

function loadKey(): Hex {
  const p = process.env.KAIROS_DEPLOYER_ENV || "/home/box/.secrets/kairos/deployer.env";
  const line = readFileSync(p, "utf8").split("\n").find((l) => l.startsWith("DEPLOYER_PRIVATE_KEY="));
  const pk = line?.slice("DEPLOYER_PRIVATE_KEY=".length).trim() as Hex | undefined;
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) throw new Error("deployer key missing or malformed (value not shown)");
  return pk;
}
const account = privateKeyToAccount(loadKey());
const me = account.address;
const rpc = process.env.MAINNET_RPC_OVERRIDE || process.env.MAINNET_RPC || NET.rpc;
const rrpc = process.env.REACTIVE_RPC_OVERRIDE || "https://mainnet-rpc.rnk.dev/";
const pub = createPublicClient({ chain: NET.chain, transport: http(rpc, { retryCount: 4 }) });
const wal = createWalletClient({ account, chain: NET.chain, transport: http(rpc, { retryCount: 1 }) });
const rpub = createPublicClient({ chain: reactiveChain, transport: http(rrpc, { retryCount: 4 }) });
const rwal = createWalletClient({ account, chain: reactiveChain, transport: http(rrpc, { retryCount: 1 }) });
const DRY = !!process.env.MAINNET_RPC_OVERRIDE;

const statePath = resolve(ROOT, `docs/data/mainnet-state.${chainName}${DRY ? ".dryrun" : ""}.json`);
type State = Record<string, any>;
const st: State = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : { chain: chainName, txs: [] };
const save = () => writeFileSync(statePath, JSON.stringify(st, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n");

const erc20 = parseAbi([
  "function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)",
  "function allowance(address,address) view returns (uint256)",
]);
const routerAbi = parseAbi([
  "function getAmountsOut(uint256,address[]) view returns (uint256[])",
  "function swapExactETHForTokens(uint256,address[],address,uint256) payable returns (uint256[])",
  "function factory() view returns (address)",
]);
const wethAbi = parseAbi(["function deposit() payable"]);
const pairAbi = parseAbi(["function factory() view returns (address)", "function token0() view returns (address)",
  "function getReserves() view returns (uint112,uint112,uint32)"]);
const proxyAbi = parseAbi(["function depositTo(address) payable", "function debt(address) view returns (uint256)"]);
const portalAbi = parseAbi(["function bridge(uint256,address,uint256) payable", "function gas_fee() view returns (uint256)"]);

function artifact(file: string, name: string): { abi: any[]; bytecode: Hex } {
  const j = JSON.parse(readFileSync(resolve(ROOT, "contracts/out", file, `${name}.json`), "utf8"));
  return { abi: j.abi, bytecode: j.bytecode.object };
}

async function send(label: string, req: any, client = wal, p: any = pub) {
  if (!req.gas) {
    const est = await p.estimateGas({ account, ...req });
    req = { ...req, gas: (est * 13n) / 10n }; // 30% headroom: tight estimates OOG inside V2 swaps
  }
  const hash = await client.sendTransaction(req);
  const r = await p.waitForTransactionReceipt({ hash, timeout: 180_000 });
  if (r.status !== "success") throw new Error(`${label} reverted: ${hash}`);
  const l1 = (r as any).l1Fee ? BigInt((r as any).l1Fee) : 0n;
  const fee = r.gasUsed * r.effectiveGasPrice + l1;
  st.txs.push({ label, hash, chain: client === rwal ? 1597 : NET.id, gasUsed: r.gasUsed, feeWei: fee,
    value: req.value ?? 0n, contract: r.contractAddress ?? undefined, block: r.blockNumber });
  save();
  console.log(`  ✓ ${label}  ${hash}  gas ${r.gasUsed}  fee ${formatEther(fee)}${r.contractAddress ? "  → " + r.contractAddress : ""}`);
  return r;
}

async function guardBalance(spend: bigint) {
  const bal = await pub.getBalance({ address: me });
  if (bal - spend < MIN_KEEP_ETH) {
    throw new Error(`refusing: balance ${formatEther(bal)} - ${formatEther(spend)} would drop under the ${formatEther(MIN_KEEP_ETH)} floor`);
  }
}

const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 600);
const enc = (abi: any, functionName: string, args: any[]) => ({ abi, functionName, args });
import { encodeFunctionData, encodeDeployData } from "viem";

async function main() {
  console.log(`[${chainName}${DRY ? " DRY-RUN fork" : " MAINNET"}] deployer ${me}`);
  if ((await pub.getChainId()) !== NET.id) throw new Error("wrong chain id");
  const factory = await pub.readContract({ address: NET.pair, abi: pairAbi, functionName: "factory" });
  const rFactory = await pub.readContract({ address: ROUTER, abi: routerAbi, functionName: "factory" });
  if (factory.toLowerCase() !== rFactory.toLowerCase()) throw new Error("router/pair factory mismatch");

  if (step === "plan" || step === "status") {
    console.log("ETH", formatEther(await pub.getBalance({ address: me })),
      "USDC", formatUnits(await pub.readContract({ address: NET.usdc, abi: erc20, functionName: "balanceOf", args: [me] }), 6),
      "WETH", formatEther(await pub.readContract({ address: NET.weth, abi: erc20, functionName: "balanceOf", args: [me] })));
    if (chainName === "base") console.log("wREACT", formatEther(await pub.readContract({ address: WREACT, abi: erc20, functionName: "balanceOf", args: [me] })));
    console.log("REACT on 1597", formatEther(await rpub.getBalance({ address: me })), "nonce", await rpub.getTransactionCount({ address: me }));
    console.log("state", JSON.stringify(st, (_, v) => (typeof v === "bigint" ? v.toString() : v), 1).slice(0, 1500));
    return;
  }

  if (step === "buy") {
    if (st.bought) return console.log("already bought");
    const spend = SEED_ETH_PER_SIDE * 2n + (chainName === "base" ? REACT_BUY_ETH : 0n);
    await guardBalance(spend);
    const p1 = [NET.weth, NET.usdc];
    const q1 = (await pub.readContract({ address: ROUTER, abi: routerAbi, functionName: "getAmountsOut", args: [SEED_ETH_PER_SIDE, p1] }))[1];
    await send(`swap ${formatEther(SEED_ETH_PER_SIDE)} ETH → USDC (min ${formatUnits((q1 * 995n) / 1000n, 6)})`, {
      to: ROUTER, value: SEED_ETH_PER_SIDE,
      data: encodeFunctionData(enc(routerAbi, "swapExactETHForTokens", [(q1 * 995n) / 1000n, p1, me, deadline()]) as any),
    });
    await send(`wrap ${formatEther(SEED_ETH_PER_SIDE)} ETH → WETH`, {
      to: NET.weth, value: SEED_ETH_PER_SIDE, data: encodeFunctionData(enc(wethAbi, "deposit", []) as any),
    });
    if (chainName === "base") {
      const p2 = [NET.weth, NET.usdc, WREACT];
      const q2 = (await pub.readContract({ address: ROUTER, abi: routerAbi, functionName: "getAmountsOut", args: [REACT_BUY_ETH, p2] }))[2];
      await send(`swap ${formatEther(REACT_BUY_ETH)} ETH → wREACT via WETH/USDC/REACT V2 (min ${formatEther((q2 * 98n) / 100n)})`, {
        to: ROUTER, value: REACT_BUY_ETH,
        data: encodeFunctionData(enc(routerAbi, "swapExactETHForTokens", [(q2 * 98n) / 100n, p2, me, deadline()]) as any),
      });
    }
    st.bought = true; save();
    return;
  }

  if (step === "bridge-react") {
    if (chainName !== "base") throw new Error("bridge from base only");
    if (st.bridged) return console.log("already bridged", st.bridged);
    const amt = await pub.readContract({ address: WREACT, abi: erc20, functionName: "balanceOf", args: [me] });
    if (amt < parseEther("5")) throw new Error(`only ${formatEther(amt)} wREACT`);
    const gasFee = await pub.readContract({ address: PORTAL, abi: portalAbi, functionName: "gas_fee" });
    const block = await pub.getBlock();
    const fee = (block.baseFeePerGas! * gasFee * 3n); // 3× headroom for basefee drift; the portal refunds the excess
    await guardBalance(fee);
    await send("approve wREACT → Token Portal", { to: WREACT, data: encodeFunctionData(enc(erc20, "approve", [PORTAL, amt]) as any) });
    const uniqueish = BigInt(Date.now());
    await send(`Token Portal bridge ${formatEther(amt)} wREACT → REACT on Reactive mainnet`, {
      to: PORTAL, value: fee, data: encodeFunctionData(enc(portalAbi, "bridge", [uniqueish, me, amt]) as any),
    });
    st.bridged = { amount: amt, uniqueish }; save();
    return;
  }

  if (step === "vault") {
    if (st.vault) return console.log("vault exists", st.vault);
    // precompute the reactive address: deployer's next nonce on Reactive mainnet (+ offset if another deploy precedes)
    const rNonce = await rpub.getTransactionCount({ address: me, blockTag: "pending" }) + Number(process.env.REACTIVE_NONCE_OFFSET || 0);
    st.reactiveNonce = rNonce;
    st.reactivePredicted = getContractAddress({ from: me, nonce: BigInt(rNonce) });
    console.log(`  reactive will deploy at ${st.reactivePredicted} (1597 nonce ${rNonce})`);
    const a = artifact("KairosVaultMainnet.sol", "KairosVaultMainnet");
    const r = await send("deploy KairosVaultMainnet", {
      data: encodeDeployData({ abi: a.abi, bytecode: a.bytecode, args: [NET.proxy, st.reactivePredicted, NET.pair, POLICY] }),
    });
    st.vault = r.contractAddress; st.vaultBlock = r.blockNumber; save();
    const usdc = await pub.readContract({ address: NET.usdc, abi: erc20, functionName: "balanceOf", args: [me] });
    const weth = await pub.readContract({ address: NET.weth, abi: erc20, functionName: "balanceOf", args: [me] });
    const t0 = (await pub.readContract({ address: NET.pair, abi: pairAbi, functionName: "token0" })).toLowerCase();
    const wethIs0 = t0 === NET.weth.toLowerCase();
    await send("approve WETH → vault", { to: NET.weth, data: encodeFunctionData(enc(erc20, "approve", [st.vault, weth]) as any) });
    await send("approve USDC → vault", { to: NET.usdc, data: encodeFunctionData(enc(erc20, "approve", [st.vault, usdc]) as any) });
    const [m0, m1] = wethIs0 ? [weth, usdc] : [usdc, weth];
    await send(`vault.deposit ${formatEther(weth)} WETH + ${formatUnits(usdc, 6)} USDC (first shares)`, {
      to: st.vault, data: encodeFunctionData(enc(a.abi, "deposit", [m0, m1, 0n, me]) as any),
    });
    st.deposited = { weth, usdc }; save();
    return;
  }

  if (step === "fund") {
    if (st.funded) return console.log("funded");
    await guardBalance(PROXY_RESERVE + VAULT_BALANCE);
    await send(`proxy.depositTo(vault) ${formatEther(PROXY_RESERVE)} ETH`, {
      to: NET.proxy, value: PROXY_RESERVE, data: encodeFunctionData(enc(proxyAbi, "depositTo", [st.vault]) as any),
    });
    await send(`fund vault balance ${formatEther(VAULT_BALANCE)} ETH`, { to: st.vault, value: VAULT_BALANCE });
    st.funded = true; save();
    return;
  }

  if (step === "reactive") {
    if (st.reactive) return console.log("reactive exists", st.reactive);
    const nonce = await rpub.getTransactionCount({ address: me, blockTag: "pending" });
    if (nonce !== st.reactiveNonce) throw new Error(`1597 nonce ${nonce} != precomputed ${st.reactiveNonce}: abort`);
    const a = artifact("KairosReactiveMainnet.sol", "KairosReactiveMainnet");
    const vAbi = artifact("KairosVaultMainnet.sol", "KairosVaultMainnet").abi;
    const [b0, b1] = (await pub.readContract({ address: st.vault, abi: vAbi, functionName: "balances" })) as [bigint, bigint];
    const rb = await rpub.getBalance({ address: me });
    if (rb < REACTIVE_VALUE + parseEther("1")) throw new Error(`need ≥ ${formatEther(REACTIVE_VALUE + parseEther("1"))} REACT on 1597 (have ${formatEther(rb)})`);
    const data = encodeDeployData({ abi: a.abi, bytecode: a.bytecode, args: [
      BigInt(NET.id), NET.pair, st.vault,
      { targetWeightBps: POLICY.targetWeightBps, bandBps: POLICY.bandBps, ...GATES }, CALLBACK_GAS_LIMIT, b0, b1] });
    const r = await send("deploy KairosReactiveMainnet on Reactive mainnet", {
      data, value: REACTIVE_VALUE, nonce, gasPrice: 100_000_000_000n, type: "legacy",
    }, rwal, rpub);
    if (r.contractAddress!.toLowerCase() !== st.reactivePredicted.toLowerCase()) throw new Error(`reactive at ${r.contractAddress}, expected ${st.reactivePredicted}`);
    st.reactive = r.contractAddress; st.reactiveBlock = r.blockNumber; save();
    return;
  }
  if (step === "bridge-arb") {
    // Across: native ETH Base → Arbitrum to the deployer itself. Official SpokePool from the Across API, checked.
    if (chainName !== "base") throw new Error("run with --chain base");
    if (st.acrossDeposit) return console.log("already bridged", st.acrossDeposit);
    const amount = parseEther(process.env.ARB_BRIDGE_ETH || "0.0032");
    await guardBalance(amount);
    const q = await (await fetch(`https://app.across.to/api/suggested-fees?inputToken=${NET.weth}&outputToken=0x82aF49447D8a07e3bd95BD0d56f35241523fBab1&originChainId=8453&destinationChainId=42161&amount=${amount}&depositor=${me}&recipient=${me}`)).json();
    const SPOKE = "0x09aea4b2242abC8bb4BB78D537A67a245A7bEC64";
    if (q.spokePoolAddress.toLowerCase() !== SPOKE.toLowerCase()) throw new Error(`unexpected spoke ${q.spokePoolAddress}`);
    const out = BigInt(q.outputAmount);
    if (amount - out > parseEther("0.00005")) throw new Error(`Across fee too high: ${formatEther(amount - out)}`);
    const spokeAbi = parseAbi(["function depositV3(address depositor,address recipient,address inputToken,address outputToken,uint256 inputAmount,uint256 outputAmount,uint256 destinationChainId,address exclusiveRelayer,uint32 quoteTimestamp,uint32 fillDeadline,uint32 exclusivityDeadline,bytes message) payable"]);
    const r = await send(`Across depositV3 ${formatEther(amount)} ETH Base → Arbitrum (min out ${formatEther(out)}, fee ${formatEther(amount - out)})`, {
      to: SPOKE, value: amount,
      data: encodeFunctionData(enc(spokeAbi, "depositV3", [me, me, NET.weth, "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1", amount, out, 42161n,
        q.exclusiveRelayer, Number(q.timestamp), Number(q.fillDeadline), Number(q.exclusivityDeadline), "0x"]) as any),
    });
    st.acrossDeposit = { amount, out, hash: r.transactionHash }; save();
    return;
  }

  if (step === "set-gas") {
    // The proxy itself burns ~80k gas (L1-fee bound, accounting) inside the relayer's gas limit, so the vault gets
    // ~45% less than callbackGasLimit. 400k starved the first live callback (OOG inside the USDC transfer).
    const g = BigInt(process.env.CALLBACK_GAS || "700000");
    const a = artifact("KairosReactiveMainnet.sol", "KairosReactiveMainnet");
    await send(`reactive.setCallbackGasLimit(${g})`, {
      to: st.reactive, data: encodeFunctionData(enc(a.abi, "setCallbackGasLimit", [g]) as any), gasPrice: 100_000_000_000n, type: "legacy",
    }, rwal, rpub);
    st.callbackGasLimit = g; save();
    return;
  }
  throw new Error(`unknown step ${step}`);
}
main().catch((e) => { console.error("ERROR:", e.shortMessage || e.message); process.exit(1); });
