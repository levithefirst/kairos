/**
 * Retires the v1 contracts after the v2 redeploy: pauses the v1 vault and the v1 reactive contract and returns the
 * v1 reactive's lREACT (and the v1 vault's ETH balance) to the deployer. With no balance left, the v1 reactive
 * contract goes inactive at its next charge, so it stops paying for every pair Sync.
 * Usage: npx tsx scripts/retire-v1.ts
 */
import { formatEther } from "viem";
import { clients, loadState, LASNA_FEES } from "./lib/env.js";
import { reactiveAbi, vaultAbi } from "../web/shared/abi.js";
import { explorer } from "../web/shared/chains.js";

const { account, base, lasna, baseW, lasnaW } = clients();
const prev = loadState().previous;
if (!prev) throw new Error("no previous (v1) contracts recorded in the state");

async function main() {
  const h1 = await lasnaW.writeContract({ address: prev!.reactive, abi: reactiveAbi, functionName: "setPaused", args: [true], ...LASNA_FEES });
  await lasna.waitForTransactionReceipt({ hash: h1 });
  console.log(`v1 reactive paused   ${explorer.lasnaTx(h1)}`);
  const rb = await lasna.getBalance({ address: prev!.reactive });
  if (rb > 0n) {
    const h2 = await lasnaW.writeContract({ address: prev!.reactive, abi: reactiveAbi, functionName: "withdrawNative", args: [account.address, rb], ...LASNA_FEES });
    await lasna.waitForTransactionReceipt({ hash: h2 });
    console.log(`v1 reactive → deployer ${formatEther(rb)} lREACT  ${explorer.lasnaTx(h2)}`);
  }
  const h3 = await baseW.writeContract({ address: prev!.vault, abi: vaultAbi, functionName: "setPaused", args: [true] });
  await base.waitForTransactionReceipt({ hash: h3 });
  console.log(`v1 vault paused      ${explorer.baseTx(h3)}`);
  const vb = await base.getBalance({ address: prev!.vault });
  if (vb > 0n) {
    const h4 = await baseW.writeContract({ address: prev!.vault, abi: vaultAbi, functionName: "withdrawNative", args: [account.address, vb] });
    await base.waitForTransactionReceipt({ hash: h4 });
    console.log(`v1 vault → deployer  ${formatEther(vb)} ETH  ${explorer.baseTx(h4)}`);
  }
}
main().catch((e) => {
  console.error(e.shortMessage || e);
  process.exit(1);
});
