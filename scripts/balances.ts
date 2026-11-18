/**
 * Funds report for everything that keeps the demo alive. Exit code 2 if anything is below its floor.
 * Usage: npm run balances            (add --json for machine-readable output)
 *
 * Floors (testnet units), chosen from measured per-loop costs in docs/data/numbers.json:
 *   relayer   ≥ 0.002 ETH  (the guest API refuses to send below this and the site says so)
 *   vault     ≥ 0.003 ETH  (balance + callback-proxy reserves; any proxy debt blocks callbacks)
 *   reactive  ≥ 1 lREACT   (balance + system reserves; any debt stops react())
 *   deployer  ≥ 0.02 ETH and ≥ 3 lREACT (to run npm run topup)
 *   keeper    ≥ 0.002 ETH  (baseline bot only)
 */
import { formatEther, parseEther, type Address } from "viem";
import { clients, env, loadDeployments } from "./lib/env.js";
import { payableServiceAbi } from "../web/shared/abi.js";
import { CALLBACK_PROXY, SYSTEM_CONTRACT } from "../web/shared/chains.js";

const { base, lasna, account } = clients();
const d = loadDeployments();
type Row = { name: string; address: Address; chain: string; funds: string; debt: string; floor: string; ok: boolean };

async function main() {
  const rows: Row[] = [];
  const add = (name: string, address: Address, chain: string, funds: bigint, debt: bigint, floor: bigint) =>
    rows.push({ name, address, chain, funds: formatEther(funds), debt: formatEther(debt), floor: formatEther(floor), ok: funds >= floor && debt === 0n });

  const v = d.baseSepolia.vault;
  const [vBal, vRes, vDebt] = await Promise.all([
    base.getBalance({ address: v }),
    base.readContract({ address: CALLBACK_PROXY, abi: payableServiceAbi, functionName: "reserves", args: [v] }) as Promise<bigint>,
    base.readContract({ address: CALLBACK_PROXY, abi: payableServiceAbi, functionName: "debt", args: [v] }) as Promise<bigint>,
  ]);
  add("vault (callback fees)", v, "Base Sepolia ETH", vBal + vRes, vDebt, parseEther("0.003"));

  const r = d.lasna.reactive;
  const [rBal, rRes, rDebt] = await Promise.all([
    lasna.getBalance({ address: r }),
    lasna.readContract({ address: SYSTEM_CONTRACT, abi: payableServiceAbi, functionName: "reserves", args: [r] }) as Promise<bigint>,
    lasna.readContract({ address: SYSTEM_CONTRACT, abi: payableServiceAbi, functionName: "debt", args: [r] }) as Promise<bigint>,
  ]);
  add("reactive (react fees)", r, "Lasna lREACT", rBal + rRes, rDebt, parseEther("1"));

  if (d.relayer) add("guest relayer", d.relayer, "Base Sepolia ETH", await base.getBalance({ address: d.relayer }), 0n, parseEther("0.002"));
  add("deployer (top-ups)", account.address, "Base Sepolia ETH", await base.getBalance({ address: account.address }), 0n, parseEther("0.02"));
  add("deployer (top-ups)", account.address, "Lasna lREACT", await lasna.getBalance({ address: account.address }), 0n, parseEther("3"));
  const keeper = (d.keeper || env.keeper) as Address | "";
  if (keeper) add("keeper bot (baseline)", keeper, "Base Sepolia ETH", await base.getBalance({ address: keeper }), 0n, parseEther("0.002"));

  if (process.argv.includes("--json")) console.log(JSON.stringify(rows, null, 2));
  else {
    for (const x of rows) {
      console.log(`${x.ok ? "ok " : "LOW"}  ${x.name.padEnd(24)} ${x.chain.padEnd(17)} ${Number(x.funds).toFixed(6).padStart(14)}  debt ${x.debt}  floor ${x.floor}  ${x.address}`);
    }
  }
  if (rows.some((x) => !x.ok)) {
    console.error("\nsomething is below its floor: run `npm run topup` (and ask for testnet funds if the deployer is low)");
    process.exitCode = 2;
  }
}
main().catch((e) => {
  console.error(e.shortMessage || e);
  process.exit(1);
});
