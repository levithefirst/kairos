/**
 * Reserve health on both chains + last loop age. Calls coverDebt() where debt > 0.
 * Usage: npm run health
 */
import { formatEther } from "viem";
import { clients, loadDeployments, LASNA_FEES } from "./lib/env.js";
import { payableServiceAbi, reactiveAbi, vaultAbi } from "../web/shared/abi.js";
import { CALLBACK_PROXY, SYSTEM_CONTRACT } from "../web/shared/chains.js";
import { recentLoops } from "../web/shared/loops.js";

const { base, lasna, baseW, lasnaW, loopClients, account } = clients();
const d = loadDeployments();

async function main() {
  const v = d.baseSepolia.vault;
  const r = d.lasna.reactive;
  const [vBal, vRes, vDebt, rBal, rRes, rDebt, depB, depL] = await Promise.all([
    base.getBalance({ address: v }),
    base.readContract({ address: CALLBACK_PROXY, abi: payableServiceAbi, functionName: "reserves", args: [v] }),
    base.readContract({ address: CALLBACK_PROXY, abi: payableServiceAbi, functionName: "debt", args: [v] }),
    lasna.getBalance({ address: r }),
    lasna.readContract({ address: SYSTEM_CONTRACT, abi: payableServiceAbi, functionName: "reserves", args: [r] }),
    lasna.readContract({ address: SYSTEM_CONTRACT, abi: payableServiceAbi, functionName: "debt", args: [r] }),
    base.getBalance({ address: account.address }),
    lasna.getBalance({ address: account.address }),
  ]);
  const relayer = d.relayer ? await base.getBalance({ address: d.relayer }) : null;
  console.log(`vault     ${v}\n  balance ${formatEther(vBal)} ETH | proxy reserves ${formatEther(vRes as bigint)} | debt ${formatEther(vDebt as bigint)}`);
  console.log(`reactive  ${r}\n  balance ${formatEther(rBal)} lREACT | system reserves ${formatEther(rRes as bigint)} | debt ${formatEther(rDebt as bigint)}`);
  if (relayer !== null) console.log(`relayer   ${d.relayer}  ${formatEther(relayer)} ETH`);
  console.log(`deployer  ${account.address}  ${formatEther(depB)} ETH | ${formatEther(depL)} lREACT`);

  const loops = await recentLoops(loopClients, d, 1);
  if (loops[0]?.origin) {
    const age = Math.round(Date.now() / 1000 - loops[0].origin.timestamp);
    console.log(`last loop ${age}s ago  origin ${loops[0].originTx}  callback ${loops[0].callback?.tx ?? "pending"}`);
  } else console.log("last loop: none in the last ~2.5 h of Lasna blocks");

  if ((vDebt as bigint) > 0n) {
    const h = await baseW.writeContract({ address: v, abi: vaultAbi, functionName: "coverDebt" });
    console.log(`vault coverDebt() → ${h}`);
  }
  if ((rDebt as bigint) > 0n) {
    const h = await lasnaW.writeContract({ address: r, abi: reactiveAbi, functionName: "coverDebt", ...LASNA_FEES });
    console.log(`reactive coverDebt() → ${h}`);
  }
  const lowV = vBal + (vRes as bigint) < 3_000_000_000_000_000n;
  const lowR = rBal + (rRes as bigint) < 1_000_000_000_000_000_000n;
  if (lowV || lowR || (relayer !== null && relayer < 2_000_000_000_000_000n)) {
    console.log("LOW: run npm run topup");
    process.exitCode = 2;
  }
}
main().catch((e) => {
  console.error(e.shortMessage || e);
  process.exit(1);
});
