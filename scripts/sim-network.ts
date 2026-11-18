/**
 * LOCAL TEST ONLY. Simulates the Reactive Network between two anvil forks (Base Sepolia :8545, Lasna :8546),
 * so the UI, the API and the e2e runner can be exercised before testnet funds arrive.
 *
 * For each subscribed log on the Base fork (pair Sync, vault Holdings / RebalanceSkipped) it calls
 * KairosReactive.react() on the Lasna fork *as the real system contract* (impersonated). The real system
 * contract code then emits its callback-request event; the simulator decodes that event's V1.0
 * configuration, injects the requester address into the first payload argument (as the network does) and
 * sends it to the recipient from the real callback proxy address (impersonated) on the Base fork.
 *
 * Usage: KAIROS_STATE=deployments/local-state.json npx tsx scripts/sim-network.ts
 */
import { createPublicClient, http, decodeAbiParameters, encodeFunctionData, keccak256, toHex, type Hex, type Address } from "viem";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, STATE_PATH } from "./lib/env.js";

const BASE = process.env.SIM_BASE || "http://127.0.0.1:8545";
const LASNA = process.env.SIM_LASNA || "http://127.0.0.1:8546";
const SYSTEM = "0x8888888888888888888888888888888888888888";
const PROXY = "0x476F44b11F5C942c58f4c8E3d0300E5710743585";
const CB_EVENT = "0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133"; // kairos:allow-hex (system callback-request event, observed)
const LAG_MS = Number(process.env.SIM_LAG_MS || "400");

const st = JSON.parse(readFileSync(STATE_PATH, "utf8"));
const base = createPublicClient({ transport: http(BASE) });
const lasna = createPublicClient({ transport: http(LASNA) });
const T = {
  sync: keccak256(toHex("Sync(uint112,uint112)")),
  hold: keccak256(toHex("Holdings(uint256,uint256)")),
  policy: keccak256(toHex("PolicyUpdated((uint16,uint16,uint16,uint16,uint32))")),
  skip: keccak256(toHex("RebalanceSkipped(bytes32,string)")),
};
const reactAbi = [{
  type: "function", name: "react", stateMutability: "nonpayable", outputs: [],
  inputs: [{ name: "log_", type: "tuple", components: [
    { name: "chainId", type: "uint256" }, { name: "contractAddress", type: "address" },
    { name: "topic0", type: "uint256" }, { name: "topic1", type: "uint256" }, { name: "topic2", type: "uint256" }, { name: "topic3", type: "uint256" },
    { name: "data", type: "bytes" }, { name: "blockNumber", type: "uint256" }, { name: "opCode", type: "uint256" },
    { name: "blockHash", type: "uint256" }, { name: "txHash", type: "uint256" }, { name: "logIndex", type: "uint256" },
  ] }],
}] as const;

const rpc = (c: typeof base, method: string, params: unknown[]) => c.request({ method: method as any, params: params as any });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function send(c: typeof base, from: string, to: string, data: Hex, gas: bigint) {
  const h = (await rpc(c, "eth_sendTransaction", [{ from, to, data, gas: `0x${gas.toString(16)}` }])) as Hex;
  return c.waitForTransactionReceipt({ hash: h, pollingInterval: 50 });
}

async function main() {
  for (const [c, who] of [[lasna, SYSTEM], [base, PROXY]] as const) {
    await rpc(c, "anvil_impersonateAccount", [who]);
    await rpc(c, "anvil_setBalance", [who, "0x56bc75e2d63100000"]);
  }
  let from = (await base.getBlockNumber()) + 1n;
  console.log(`sim: watching Base fork from block ${from}; reactive ${st.reactive}`);
  for (;;) {
    const to = await base.getBlockNumber();
    if (to < from) { await sleep(100); continue; }
    const logs = await base.getLogs({ address: [st.pair, st.vault] as Address[], fromBlock: from, toBlock: to });
    from = to + 1n;
    for (const l of logs) {
      const t0 = l.topics[0];
      const ok = (l.address.toLowerCase() === st.pair.toLowerCase() && t0 === T.sync)
        || (l.address.toLowerCase() === st.vault.toLowerCase() && (t0 === T.hold || t0 === T.skip || t0 === T.policy));
      if (!ok) continue;
      await sleep(LAG_MS); // mimic Lasna inclusion
      const rec = {
        chainId: 84532n, contractAddress: l.address,
        topic0: BigInt(l.topics[0] ?? 0), topic1: BigInt(l.topics[1] ?? 0), topic2: BigInt(l.topics[2] ?? 0), topic3: BigInt(l.topics[3] ?? 0),
        data: l.data, blockNumber: l.blockNumber!, opCode: BigInt(l.topics.length), blockHash: BigInt(l.blockHash!),
        txHash: BigInt(l.transactionHash!), logIndex: BigInt(l.logIndex!),
      };
      const r = await send(lasna, SYSTEM, st.reactive, encodeFunctionData({ abi: reactAbi, functionName: "react", args: [rec] }), 900_000n);
      console.log(`react(${t0 === T.sync ? "Sync" : t0 === T.hold ? "Holdings" : "Skipped"}) ${r.status} gas ${r.gasUsed}`);
      for (const ev of r.logs.filter((x) => x.topics[0] === CB_EVENT)) {
        const [, cfg] = decodeAbiParameters([{ type: "uint8" }, { type: "bytes" }], ev.data) as [number, Hex];
        const [c] = decodeAbiParameters([{ type: "tuple", components: [{ type: "uint256" }, { type: "address" }, { type: "uint64" }, { type: "bytes" }] }], cfg) as any;
        const [, recipient, gasLimit, payload] = c as [bigint, Address, bigint, Hex];
        const requester = `0x${ev.topics[2]!.slice(26)}`;
        const injected = (payload.slice(0, 10) + requester.slice(2).padStart(64, "0") + payload.slice(74)) as Hex;
        await sleep(LAG_MS); // mimic proxy posting
        const cb = await send(base, PROXY, recipient, injected, gasLimit);
        console.log(`  → callback to ${recipient} ${cb.status} gas ${cb.gasUsed} tx ${cb.transactionHash}`);
      }
    }
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
