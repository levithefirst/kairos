/**
 * Live guardrail evidence for Kairos Pilot (run with the agent stopped so the request stays open):
 *  (a) the agent signer submits an OUT-OF-BOUNDS policy (band 600 > max 500): eth_call revert captured, then sent with a
 *      manual gas limit so it is mined as a reverted tx;
 *  (b) the agent signer submits a valid policy and the owner vetoes it inside the 60 s window.
 * Hashes go to deployments/pilot.json under evidence. Keys read into memory, never printed.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "dotenv";
import { createWalletClient, http, keccak256, parseAbi, stringToHex, toHex, decodeErrorResult, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "../web/shared/chains.js";
import { artifact, env, ROOT, writeJson } from "./lib/env.js";
import { v3Clients } from "./lib/v3.js";

const st = JSON.parse(readFileSync(resolve(ROOT, "deployments/pilot.json"), "utf8"));
const R = st.registry as Address;
const regAbi = artifact("PolicyRegistry.sol", "PolicyRegistry").abi;
const { base, baseW } = v3Clients(); // owner
const agentAcc = privateKeyToAccount(parse(readFileSync("/home/box/.secrets/kairos/agent.env")).AGENT_PRIVATE_KEY as Hex);
const agentW = createWalletClient({ account: agentAcc, chain: baseSepolia, transport: http(env.baseRpc) });
const rd = (fn: string) => base.readContract({ address: R, abi: regAbi, functionName: fn }) as Promise<any>;

async function upd(band: number, target: number, note: string) {
  const u = {
    requestId: await rd("currentRequestId"), nonce: await rd("nextNonce"), bandBps: band, targetWeightBps: target,
    reasoningHash: keccak256(stringToHex(note)), modelId: toHex("evidence-manual", { size: 32 }), deadline: BigInt(Math.floor(Date.now() / 1000) + 600),
  };
  const sig = await agentAcc.signTypedData({
    domain: { name: "KairosPilot", version: "1", chainId: 84532, verifyingContract: R },
    types: { PolicyUpdate: [
      { name: "requestId", type: "uint64" }, { name: "nonce", type: "uint64" }, { name: "bandBps", type: "uint16" }, { name: "targetWeightBps", type: "uint16" },
      { name: "reasoningHash", type: "bytes32" }, { name: "modelId", type: "bytes32" }, { name: "deadline", type: "uint64" },
    ] }, primaryType: "PolicyUpdate", message: u,
  });
  return { u, sig };
}

async function main() {
  for (let i = 0; i < 120 && !(await rd("requestOpen")); i++) await new Promise((r) => setTimeout(r, 2000));
  if (!(await rd("requestOpen"))) throw new Error("no open request after 240 s");
  const ev: any = (st.evidence ??= {});

  // (a) out of bounds
  const a = await upd(600, 5000, "evidence: band 600 exceeds hard max 500");
  try {
    await base.simulateContract({ account: agentAcc, address: R, abi: regAbi, functionName: "submitPolicy", args: [a.u, a.sig] });
    throw new Error("expected revert");
  } catch (e: any) {
    ev.oobEthCallRevert = e?.cause?.data?.errorName ?? e?.shortMessage ?? String(e).slice(0, 120);
    console.log(`  eth_call revert: ${ev.oobEthCallRevert}`);
  }
  const ha = await agentW.writeContract({ address: R, abi: regAbi, functionName: "submitPolicy", args: [a.u, a.sig], gas: 300_000n });
  const ra = await base.waitForTransactionReceipt({ hash: ha });
  console.log(`  OOB submit mined status=${ra.status} https://sepolia.basescan.org/tx/${ha}`);
  ev.oobRevertedTx = ha; ev.oobStatus = ra.status;

  // (b) valid then veto
  const active = { band: Number(await rd("activeBand")), target: Number(await rd("activeTarget")) };
  const b = await upd(active.band, Math.min(7000, active.target + 300), "evidence: valid policy to be vetoed by the owner");
  const hb = await agentW.writeContract({ address: R, abi: regAbi, functionName: "submitPolicy", args: [b.u, b.sig] });
  const rb = await base.waitForTransactionReceipt({ hash: hb });
  console.log(`  valid submit status=${rb.status} https://sepolia.basescan.org/tx/${hb}`);
  const hv = await baseW.writeContract({ address: R, abi: regAbi, functionName: "veto", args: [] });
  const rv = await base.waitForTransactionReceipt({ hash: hv });
  console.log(`  veto status=${rv.status} https://sepolia.basescan.org/tx/${hv}`);
  ev.vetoedSubmitTx = hb; ev.vetoTx = hv; ev.vetoStatus = rv.status;
  ev.vetoDelaySec = Number((await base.getBlock({ blockNumber: rv.blockNumber })).timestamp - (await base.getBlock({ blockNumber: rb.blockNumber })).timestamp);
  writeJson("deployments/pilot.json", st);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
