/**
 * Tops up reserves from the deployer, with hard caps.
 *   vault (Base, via proxy.depositTo):   up to 0.01 ETH per run, only if balance+reserves < 0.005
 *   reactive (Lasna, direct transfer):   up to 3 lREACT per run, only if balance+reserves < 1.5
 *   relayer (Base):                      up to 0.02 ETH per run, only if < 0.005
 * Usage: npm run topup [-- --dry]
 */
import { formatEther, parseEther, type Address } from "viem";
import { clients, loadDeployments, LASNA_FEES } from "./lib/env.js";
import { payableServiceAbi } from "../web/shared/abi.js";
import { CALLBACK_PROXY, SYSTEM_CONTRACT } from "../web/shared/chains.js";

const dry = process.argv.includes("--dry");
const { base, lasna, baseW, lasnaW } = clients();
const d = loadDeployments();

async function main() {
  const v = d.baseSepolia.vault;
  const r = d.lasna.reactive;
  const vTotal = (await base.getBalance({ address: v })) + ((await base.readContract({ address: CALLBACK_PROXY, abi: payableServiceAbi, functionName: "reserves", args: [v] })) as bigint);
  const rTotal = (await lasna.getBalance({ address: r })) + ((await lasna.readContract({ address: SYSTEM_CONTRACT, abi: payableServiceAbi, functionName: "reserves", args: [r] })) as bigint);

  if (vTotal < parseEther("0.005")) {
    console.log(`vault reserve ${formatEther(vTotal)} ETH → depositTo 0.01`);
    if (!dry) console.log(await baseW.writeContract({ address: CALLBACK_PROXY, abi: payableServiceAbi, functionName: "depositTo", args: [v], value: parseEther("0.01") }));
  } else console.log(`vault reserve ok (${formatEther(vTotal)} ETH)`);

  if (rTotal < parseEther("1.5")) {
    console.log(`reactive reserve ${formatEther(rTotal)} lREACT → +3`);
    if (!dry) console.log(await lasnaW.sendTransaction({ to: r, value: parseEther("3"), ...LASNA_FEES }));
  } else console.log(`reactive reserve ok (${formatEther(rTotal)} lREACT)`);

  if (d.relayer) {
    const rb = await base.getBalance({ address: d.relayer as Address });
    if (rb < parseEther("0.005")) {
      console.log(`relayer ${formatEther(rb)} ETH → +0.02`);
      if (!dry) console.log(await baseW.sendTransaction({ to: d.relayer as Address, value: parseEther("0.02") }));
    } else console.log(`relayer ok (${formatEther(rb)} ETH)`);
  }
}
main().catch((e) => {
  console.error(e.shortMessage || e);
  process.exit(1);
});
