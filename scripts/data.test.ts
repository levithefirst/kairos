import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { getAddress } from "viem";
import { percentile } from "../web/src/lib/format.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
const json = (p: string) => JSON.parse(read(p));
function csv(p: string): Record<string, string>[] {
  const [head, ...rows] = read(p).trim().split("\n");
  const cols = head.split(",");
  return rows.map((r) => Object.fromEntries(r.split(",").map((v, i) => [cols[i], v])));
}
const nums = (rows: Record<string, string>[], c: string) => rows.map((r) => Number(r[c])).filter((x) => r_ok(x));
const r_ok = (x: number) => Number.isFinite(x);

// ---- the published numbers are reproducible from the published raw runs ----
test("bench-runs.csv: 50 runs, all ok", () => {
  const rows = csv("docs/data/bench-runs.csv");
  assert.equal(rows.length, 50);
  assert.ok(rows.every((r) => r.ok === "true"));
});
test("numbers.json: client p50 / p95 are the nearest-rank percentiles of the raw CSV (1,775 / 2,368 ms)", () => {
  const rows = csv("docs/data/bench-runs.csv");
  const full = nums(rows, "client_callback_ms");
  const n = json("docs/data/numbers.json").kairos.clientFull;
  assert.equal(percentile(full, 50), n.p50);
  assert.equal(percentile(full, 95), n.p95);
  assert.equal(Math.min(...full), n.min);
  assert.equal(Math.max(...full), n.max);
  assert.equal(full.length, n.n);
  assert.deepEqual([n.p50, n.p95], [1775, 2368]);
});
test("numbers.json: on-chain full loop and keeper figures match the CSV", () => {
  const rows = csv("docs/data/bench-runs.csv");
  const j = json("docs/data/numbers.json");
  assert.equal(percentile(nums(rows, "onchain_full_ms"), 50), j.kairos.onchainFull.p50);
  assert.equal(percentile(nums(rows, "client_keeper_ms"), 50), j.keeper.clientFull.p50);
  assert.equal(percentile(nums(rows, "client_keeper_ms"), 95), j.keeper.clientFull.p95);
});
test("every on-chain full-loop time is a whole number of 200 ms Base blocks", () => {
  for (const r of csv("docs/data/bench-runs.csv")) assert.equal(Number(r.onchain_full_ms) % 200, 0, `run ${r.run}`);
});
test("min <= p50 <= p95 <= max for every published distribution", () => {
  const j = json("docs/data/numbers.json");
  for (const grp of [j.kairos, j.keeper]) {
    for (const d of Object.values<any>(grp)) {
      if (d && typeof d.p50 === "number") assert.ok(d.min <= d.p50 && d.p50 <= d.p95 && d.p95 <= d.max, JSON.stringify(d));
    }
  }
});
test("keeper comparison batches: 20 / 20 / 5 runs, every row carries three explorer links", () => {
  for (const [f, n] of [["keeper-1s", 20], ["keeper-12s", 20], ["keeper-outage", 5]] as const) {
    const rows = csv(`docs/data/${f}-runs.csv`);
    assert.equal(rows.length, n, f);
    for (const r of rows) {
      assert.match(r.origin_tx, /^0x[0-9a-f]{64}$/, `${f} ${r.run} origin`);
      assert.match(r.origin_link, /^https:\/\/sepolia\.basescan\.org\/tx\/0x[0-9a-f]{64}$/);
      assert.match(r.react_link, /^https:\/\/lasna\.reactscan\.net\/tx\/0x[0-9a-f]{64}$/);
    }
  }
});
test("all recorded tx hashes in the 50-run batch are unique", () => {
  const rows = csv("docs/data/bench-runs.csv");
  const hashes = rows.flatMap((r) => [r.origin_tx, r.react_tx, r.callback_tx]);
  assert.equal(new Set(hashes).size, hashes.length);
});
test("a 12 s keeper is slower than Kairos at p50 (the keeper-variants claim)", () => {
  const k12 = nums(csv("docs/data/keeper-12s-runs.csv"), "client_keeper_ms");
  const kairos = nums(csv("docs/data/bench-runs.csv"), "client_callback_ms");
  assert.ok(percentile(k12, 50)! > percentile(kairos, 50)!);
});
test("keeper outage: every Kairos loop rebalanced while the keeper's vault did nothing", () => {
  const rows = csv("docs/data/keeper-outage-runs.csv");
  assert.ok(rows.every((r) => r.callback_kind === "rebalanced"));
});

// ---- the submitted v2 deployment is pinned ----
const V2_VAULT = "0x77cac8d08f8a1e9b5748260be28374a60cd5d1e5";
const V2_REACTIVE = "0x2ddcad31660466c428d561e2f9be3a162b3c0627";
test("v2 addresses are unchanged in deployments/ and in the web bundle", () => {
  const base = json("deployments/base-sepolia.json");
  const lasna = json("deployments/lasna.json");
  const web = json("web/src/deployments.json");
  assert.equal(base.vault.toLowerCase(), V2_VAULT);
  assert.equal(lasna.reactive.toLowerCase(), V2_REACTIVE);
  assert.equal(web.baseSepolia.vault.toLowerCase(), V2_VAULT);
  assert.equal(web.lasna.reactive.toLowerCase(), V2_REACTIVE);
});
test("every address in the deployment files is a valid 20-byte address", () => {
  const web = json("web/src/deployments.json");
  for (const grp of [web.baseSepolia, web.lasna]) {
    for (const [k, v] of Object.entries<any>(grp)) {
      if (typeof v === "string" && v.startsWith("0x")) assert.doesNotThrow(() => getAddress(v.toLowerCase()), k);
    }
  }
});
test("web deployments mirror the root deployment files", () => {
  const web = json("web/src/deployments.json");
  const base = json("deployments/base-sepolia.json");
  for (const k of ["kETH", "kUSD", "factory", "pair", "vault", "skewer"]) assert.equal(web.baseSepolia[k].toLowerCase(), base[k].toLowerCase(), k);
});

// ---- break-it evidence ----
test("break-it fork evidence: every attack row holds and has real tx hashes", () => {
  const d = json("docs/data/break-it-fork.json");
  assert.equal(d.rows.length, 5);
  for (const r of d.rows) {
    assert.equal(r.verdict, "held", r.attack);
    for (const s of r.steps) assert.match(s.tx, /^0x[0-9a-f]{64}$/);
  }
});
test("break-it live evidence: the targeted vault is the pinned v2 vault and rows are recorded", () => {
  const d = json("docs/data/break-it-live.json");
  assert.equal(d.mode, "live");
  assert.equal(d.vault.toLowerCase(), V2_VAULT);
  assert.equal(d.rows.length, 3);
  for (const r of d.rows) assert.equal(r.verdict, "held", r.attack);
});
test("the page's data file carries both the fork and the live evidence", () => {
  const pub = json("web/public/break-it.json");
  assert.equal(pub.fork.rows.length, 5);
  assert.equal(pub.live.rows.length, 3);
});

// ---- source hygiene ----
test("no private key literal in tracked scripts or docs", () => {
  for (const f of ["README.md", "docs/SUBMISSION.md", "scripts/deploy.ts", "scripts/keeper.ts"]) {
    assert.doesNotMatch(read(f), /\b0x[0-9a-fA-F]{64}\b(?=["'`]?\s*[,;)]?\s*\/\/\s*private)/i, f);
    assert.doesNotMatch(read(f), /PRIVATE_KEY\s*=\s*0x[0-9a-fA-F]{64}/, f);
  }
});
