import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeAbiParameters, keccak256, toHex, getAddress, type Address, type Hex } from "viem";
import { explorer, BASE_SEPOLIA_ID, LASNA_ID, CALLBACK_PROXY, SYSTEM_CONTRACT, BASE_BLOCK_MS } from "../web/shared/chains.js";
import { DECISION_LABEL } from "../web/shared/abi.js";
import { getLogsChunked } from "../web/shared/loops.js";
import { replayBand, type RawLog } from "../web/shared/band.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");

test("explorer links: tx and address URLs", () => {
  assert.equal(explorer.baseTx("0xabc"), "https://sepolia.basescan.org/tx/0xabc");
  assert.equal(explorer.baseAddr("0xabc"), "https://sepolia.basescan.org/address/0xabc");
  assert.equal(explorer.lasnaTx("0xabc"), "https://lasna.reactscan.net/tx/0xabc");
  assert.equal(explorer.lasnaAddr("0xabc"), "https://lasna.reactscan.net/address/0xabc");
  assert.ok(explorer.baseWrite("0xabc").endsWith("#writeContract"));
});
test("explorer.sourcify: lowercase input is turned into the EIP-55 checksummed address (lowercase shows 'not found')", () => {
  const lower = "0x77cac8d08f8a1e9b5748260be28374a60cd5d1e5";
  const url = explorer.sourcify(BASE_SEPOLIA_ID, lower);
  assert.equal(url, `https://repo.sourcify.dev/84532/${getAddress(lower)}`);
  assert.notEqual(url.split("/").pop(), lower);
});
test("chain constants", () => {
  assert.equal(BASE_SEPOLIA_ID, 84532);
  assert.equal(LASNA_ID, 5318007);
  assert.equal(SYSTEM_CONTRACT, "0x8888888888888888888888888888888888888888");
  assert.equal(BASE_BLOCK_MS, 200);
  assert.equal(getAddress(CALLBACK_PROXY), CALLBACK_PROXY, "proxy constant is checksummed");
});
test("DECISION_LABEL matches the CODE_* constants in KairosReactive.sol", () => {
  const src = read("contracts/src/KairosReactive.sol");
  const codes = [...src.matchAll(/uint8 public constant CODE_([A-Z_]+) = (\d+);/g)].map((m) => [m[1], Number(m[2])] as const);
  assert.ok(codes.length >= 6, "found the code table");
  const expected: Record<string, string> = { IN_BAND: "in band", PENDING: "pending", COOLDOWN: "cooldown", DUST: "dust", PAUSED: "paused", REQUEST: "rebalance requested" };
  for (const [name, n] of codes) assert.equal(DECISION_LABEL[n], expected[name], `code ${name}=${n}`);
});

test("getLogsChunked: covers [from, to] exactly once with ranges no wider than max", async () => {
  const calls: [bigint, bigint][] = [];
  const out = await getLogsChunked(async (a, b) => (calls.push([a, b]), [a]), 100n, 650n, 200n);
  assert.deepEqual(calls, [[100n, 299n], [300n, 499n], [500n, 650n]]);
  assert.deepEqual(out, [100n, 300n, 500n]);
  for (const [a, b] of calls) assert.ok(b - a + 1n <= 200n);
});
test("getLogsChunked: single block, and exact multiples", async () => {
  const one: [bigint, bigint][] = [];
  await getLogsChunked(async (a, b) => (one.push([a, b]), []), 5n, 5n, 200n);
  assert.deepEqual(one, [[5n, 5n]]);
  const exact: [bigint, bigint][] = [];
  await getLogsChunked(async (a, b) => (exact.push([a, b]), []), 0n, 399n, 200n);
  assert.deepEqual(exact, [[0n, 199n], [200n, 399n]]);
});
test("getLogsChunked: from > to makes no RPC calls", async () => {
  let n = 0;
  const out = await getLogsChunked(async () => (n++, []), 10n, 9n, 200n);
  assert.equal(n, 0);
  assert.deepEqual(out, []);
});
test("getLogsChunked: an RPC error propagates (no silent partial result)", async () => {
  await assert.rejects(() => getLogsChunked(async (a) => { if (a > 200n) throw new Error("rpc"); return [1]; }, 0n, 600n, 200n), /rpc/);
});

// ---- replayBand: the drift chart's data source ----
const PAIR = "0x00000000000000000000000000000000000000a1" as Address;
const VAULT = "0x00000000000000000000000000000000000000b2" as Address;
const T_SYNC = keccak256(toHex("Sync(uint112,uint112)"));
const T_HOLD = keccak256(toHex("Holdings(uint256,uint256)"));
const T_REB = keccak256(toHex("Rebalanced(bytes32,uint256,bool,uint256,uint256,uint256,uint256,uint256)"));
const u2 = (a: bigint, b: bigint) => encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [a, b]);
const E18 = 10n ** 18n;
let idx = 0;
const log = (address: Address, topic: Hex, data: Hex, block: number, tx: string): RawLog => ({
  address, topics: [topic], data, blockNumber: BigInt(block), logIndex: idx++, transactionHash: `0x${tx.padStart(64, "0")}`,
});
const sync = (r0: bigint, r1: bigint, block: number, tx: string) => log(PAIR, T_SYNC, u2(r0, r1), block, tx);
const hold = (b0: bigint, b1: bigint, block: number, tx: string) => log(VAULT, T_HOLD, u2(b0, b1), block, tx);

test("replayBand: no logs -> no points", () => {
  assert.deepEqual(replayBand([], PAIR, VAULT, { bal0: E18, bal1: E18 }), []);
});
test("replayBand: a price move prices the current holdings (50% at price 1, then 1:2 -> 66.67%)", () => {
  const pts = replayBand([sync(1000n * E18, 1000n * E18, 10, "1"), sync(1000n * E18, 2000n * E18, 11, "2")], PAIR, VAULT, { bal0: 10n * E18, bal1: 10n * E18 });
  assert.deepEqual(pts.map((p) => p.w), [5000, 6666]);
  assert.ok(pts.every((p) => p.kind === "sync"));
});
test("replayBand: logs are replayed in block / log order even when given shuffled", () => {
  const a = sync(1000n * E18, 1000n * E18, 10, "1");
  const b = sync(1000n * E18, 2000n * E18, 11, "2");
  const pts = replayBand([b, a], PAIR, VAULT, { bal0: 10n * E18, bal1: 10n * E18 });
  assert.deepEqual(pts.map((p) => p.block), [10, 11]);
});
test("replayBand: a Holdings log changes the balances used for later Sync points", () => {
  const pts = replayBand(
    [hold(30n * E18, 10n * E18, 9, "9"), sync(1000n * E18, 1000n * E18, 10, "1")],
    PAIR, VAULT, { bal0: 0n, bal1: 0n },
  );
  assert.equal(pts.length, 1);
  assert.equal(pts[0].w, 7500);
});
test("replayBand: a Sync in a rebalance tx is priced with that tx's post-trade holdings and marked 'rebalance'", () => {
  const rebData = encodeAbiParameters(
    [{ type: "uint256" }, { type: "bool" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }],
    [1n, true, 5n * E18, 5n * E18, 7000n, 5000n, 1n],
  );
  const logs = [
    sync(1000n * E18, 1000n * E18, 20, "7"),
    log(VAULT, T_REB, rebData, 20, "7"),
    hold(5n * E18, 15n * E18, 20, "7"),
  ];
  const pts = replayBand(logs, PAIR, VAULT, { bal0: 5n * E18, bal1: 15n * E18 });
  assert.equal(pts[0].kind, "rebalance");
  assert.equal(pts[0].w, 2500);
});
test("replayBand: a zero reserve never divides by zero", () => {
  const pts = replayBand([sync(0n, 0n, 1, "1")], PAIR, VAULT, { bal0: E18, bal1: E18 });
  assert.equal(pts[0].w, 0);
});
test("replayBand: logs from other contracts are ignored", () => {
  const other = log("0x00000000000000000000000000000000000000c3" as Address, T_SYNC, u2(1n, 1n), 5, "5");
  assert.deepEqual(replayBand([other], PAIR, VAULT, { bal0: E18, bal1: E18 }), []);
});
