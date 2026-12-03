/** Kairos Pilot loop recorder: appends every registry + vault event (with tx hash) to docs/data/pilot-events.jsonl. */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { decodeEventLog, type Address } from "viem";
import { artifact, ROOT } from "./lib/env.js";
import { v3Reader } from "./lib/v3.js";

const st = JSON.parse(readFileSync(resolve(ROOT, "deployments/pilot.json"), "utf8"));
const OUT = resolve(ROOT, "docs/data/pilot-events.jsonl");
const CUR = resolve(ROOT, "docs/data/.pilot-cursor");
const regAbi = artifact("PolicyRegistry.sol", "PolicyRegistry").abi;
const vaultAbi = artifact("PilotVault.sol", "PilotVault").abi;
const { baseLogs } = v3Reader();
const ser = (o: any) => JSON.stringify(o, (_, v) => (typeof v === "bigint" ? v.toString() : v));

async function main() {
  let from = existsSync(CUR) ? BigInt(readFileSync(CUR, "utf8").trim()) : BigInt(st.baseDeployBlock);
  for (;;) {
    try {
      const head = await baseLogs.getBlockNumber();
      for (let a = from; a <= head; a += 9_000n) {
        const b = a + 8_999n > head ? head : a + 8_999n;
        const logs = await baseLogs.getLogs({ address: [st.registry as Address, st.vault as Address], fromBlock: a, toBlock: b });
        for (const l of logs) {
          const isReg = l.address.toLowerCase() === st.registry.toLowerCase();
          try {
            const d: any = decodeEventLog({ abi: isReg ? regAbi : vaultAbi, data: l.data, topics: l.topics });
            const line = { block: Number(l.blockNumber), tx: l.transactionHash, contract: isReg ? "registry" : "vault", event: d.eventName, args: d.args };
            appendFileSync(OUT, ser(line) + "\n");
            if (["PolicyRequested", "PolicyProposed", "PolicyActivated", "FallbackApplied", "ScorerCapped", "PolicyVetoed", "Rebalanced"].includes(d.eventName)) {
              console.log(`${new Date().toISOString()} ${d.eventName} ${l.transactionHash}`);
            }
          } catch {}
        }
        writeFileSync(CUR, String(b + 1n));
      }
      from = head + 1n;
    } catch (e: any) {
      console.log(`poll error: ${String(e?.shortMessage ?? e?.message ?? e).slice(0, 120)}`);
    }
    await new Promise((r) => setTimeout(r, 10_000));
  }
}
main();
