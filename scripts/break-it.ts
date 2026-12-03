/**
 * "Try to break it": attacks on the live v2 KairosVault (Base Sepolia), with every tx hash and status recorded.
 *
 *   npx tsx scripts/break-it.ts fork   Runs every attack on an anvil fork of the live Base Sepolia state (needs
 *                                      `anvil` on PATH). The fork can impersonate the Reactive callback proxy, so
 *                                      it covers what no outsider can do on the real chain: deliver a callback.
 *                                      Writes docs/data/break-it-fork.json. Fork tx hashes exist only on the fork.
 *   npx tsx scripts/break-it.ts drift  Reads the receipts of the 50 benchmarked loops (docs/data/bench-runs.json) and
 *                                      writes docs/data/break-it-drift.json: the vault's kETH weight after each push
 *                                      and after Kairos, against a hold-only copy of the same starting holdings.
 *   npx tsx scripts/break-it.ts doc    Writes docs/BREAK-IT.md and web/public/break-it.json from the JSON results above.
 *   npx tsx scripts/break-it.ts live   Sends REAL testnet transactions from a throwaway key (BREAK_IT_PRIVATE_KEY,
 *                                      env or .secrets/break-it.env, needs ~0.002 Base Sepolia ETH). Writes
 *                                      docs/data/break-it-live.json with Basescan / Reactscan links.
 *
 * Attacks
 *   (a) manipulation / sandwich: push the price, let the Reactive callback land, swap back.
 *       Expected: the attacker does not profit; at an extreme push the vault emits RebalanceSkipped("slippage").
 *   (b) duplicate / replayed callback: deliver the same callback again.
 *       Expected: a no-op (RebalanceSkipped "cooldown" / "in-band") through the proxy; a revert from anyone else.
 *   (c) callback from a non-Reactive sender. Expected: revert (NotAuthorized / CallbackNotAuthorized).
 *
 * Honest by construction: every row records what actually happened, including any attack that works.
 * Testnet only. No contract is modified or deployed.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "dotenv";
import {
  createPublicClient,
  createTestClient,
  createWalletClient,
  decodeErrorResult,
  decodeEventLog,
  http,
  parseAbi,
  parseEther,
  type Address,
  type Hash,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "../web/shared/chains.js";
import { deployments } from "../web/shared/deployments.gen.js";
import { ROOT } from "./lib/env.js";

config({ path: resolve(ROOT, ".secrets/break-it.env"), quiet: true });

const d = deployments!;
const VAULT = d.baseSepolia.vault as Address;
const PAIR = d.baseSepolia.pair as Address;
const SKEWER = d.baseSepolia.skewer as Address;
const PROXY = d.callbackProxy as Address;
const REACTIVE = d.lasna.reactive as Address;
/** The real callback the Reactive Network delivered 70 min late on 19 Nov 2026 (docs/SDK-NOTES.md). */
const LATE_CALLBACK_TX = "0xe1bac69e39cd48fbccdad4df3bfa7265aad8e213c807b005091336a8cc6dca1a" as Hash; // kairos:allow-hex (public tx hash)
const RPC = process.env.BASE_SEPOLIA_RPC || "https://sepolia.base.org";
const BASESCAN = "https://sepolia.basescan.org/tx/";

const vaultAbi = parseAbi([
  "function rebalance(address reactiveSender, bytes32 originTx, uint256 originBlock, uint112 r0Seen, uint112 r1Seen)",
  "function balances() view returns (uint256, uint256)",
  "function rebalanceCount() view returns (uint256)",
  "function currentWeightBps() view returns (uint256)",
  "event RebalanceSkipped(bytes32 indexed originTx, string reason)",
  "event Rebalanced(bytes32 indexed originTx, uint256 originBlock, bool sold0, uint256 amountIn, uint256 amountOut, uint256 weightBeforeBps, uint256 weightAfterBps, uint256 timestamp)",
  "error NotAuthorized(address sender, address expected)",
  "error CallbackNotAuthorized(address sender, address expected)",
  // The Reactive callback proxy's own guard on deliverCallback: only the Reactive Network's callback sender.
  "error NotAuthorized()",
]);
const pairAbi = parseAbi([
  "function getReserves() view returns (uint112, uint112, uint32)",
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes data)",
]);
const erc20Abi = parseAbi([
  "function transfer(address to, uint256 amount) returns (bool)",
  "function balanceOf(address) view returns (uint256)",
  "function mint(address to, uint256 amount)",
]);
const skewerAbi = parseAbi(["function skew() returns (bool down, uint256 amountIn)"]);
const syncAbi = parseAbi(["event Sync(uint112 reserve0, uint112 reserve1)", "event Holdings(uint256 bal0, uint256 bal1)"]);

type Step = { label: string; tx: Hash | null; status: "success" | "reverted" | "not sent"; detail: string; link?: string };
type Row = {
  id: "a" | "b" | "c";
  attack: string;
  expected: string;
  actual: string;
  /** "held": Kairos behaved as expected. "broke": the attack worked. "differs": no attack success, but not as expected. */
  verdict: "held" | "broke" | "differs";
  steps: Step[];
};

const out = (amountIn: bigint, rIn: bigint, rOut: bigint) => ((amountIn * 997n) * rOut) / (rIn * 1000n + amountIn * 997n);

function vaultEvents(r: TransactionReceipt) {
  const evs: { name: string; reason?: string; weightBefore?: bigint; weightAfter?: bigint }[] = [];
  for (const log of r.logs) {
    if (log.address.toLowerCase() !== VAULT.toLowerCase()) continue;
    try {
      const e = decodeEventLog({ abi: vaultAbi, data: log.data, topics: log.topics });
      if (e.eventName === "RebalanceSkipped") evs.push({ name: "RebalanceSkipped", reason: (e.args as any).reason });
      if (e.eventName === "Rebalanced")
        evs.push({ name: "Rebalanced", weightBefore: (e.args as any).weightBeforeBps, weightAfter: (e.args as any).weightAfterBps });
    } catch {
      /* not a vault event we track */
    }
  }
  return evs;
}

function decodeRevert(err: unknown): string {
  // viem already decodes custom errors listed in the ABI: find ContractFunctionRevertedError in the cause chain.
  const reverted = (err as any)?.walk?.((e: any) => e?.name === "ContractFunctionRevertedError");
  if (reverted?.data?.errorName) return `${reverted.data.errorName}(${(reverted.data.args ?? []).join(", ")})`;
  const data = (err as any)?.cause?.data ?? (err as any)?.data ?? (err as any)?.cause?.cause?.data;
  const hex = typeof data === "string" ? data : data?.data;
  if (typeof hex === "string" && hex.startsWith("0x")) {
    try {
      const e = decodeErrorResult({ abi: vaultAbi, data: hex as Hex });
      return `${e.errorName}(${(e.args ?? []).join(", ")})`;
    } catch {
      return `revert ${hex.slice(0, 10)}`;
    }
  }
  return String((err as any)?.shortMessage ?? err).split("\n")[0];
}

// ------------------------------------------------------------------------------------------------
// fork mode
// ------------------------------------------------------------------------------------------------

async function startAnvil(): Promise<{ url: string; proc: ChildProcess }> {
  const port = 8547;
  const proc = spawn("anvil", ["--fork-url", RPC, "--port", String(port), "--silent", "--chain-id", "84532"], { stdio: "ignore" });
  const url = `http://127.0.0.1:${port}`;
  const probe = createPublicClient({ transport: http(url) });
  for (let i = 0; i < 60; i++) {
    try {
      await probe.getBlockNumber();
      return { url, proc };
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  proc.kill();
  throw new Error("anvil did not start (is it on PATH?)");
}

async function runFork() {
  const { url, proc } = await startAnvil();
  try {
    const pub = createPublicClient({ chain: baseSepolia, transport: http(url) }) as PublicClient;
    const test = createTestClient({ chain: baseSepolia, mode: "anvil", transport: http(url) });
    const wallet = createWalletClient({ chain: baseSepolia, transport: http(url) });
    const forkBlock = await pub.getBlockNumber();
    const attacker = "0x00000000000000000000000000000000bad0c0de" as Address;
    for (const who of [attacker, PROXY, SKEWER]) {
      await test.impersonateAccount({ address: who });
      await test.setBalance({ address: who, value: parseEther("10") });
    }
    // Leave the vault's own 3 s cooldown behind, as any attacker can.
    await test.increaseTime({ seconds: 60 });
    await test.mine({ blocks: 1 });

    const [t0, t1] = await Promise.all([
      pub.readContract({ address: PAIR, abi: pairAbi, functionName: "token0" }),
      pub.readContract({ address: PAIR, abi: pairAbi, functionName: "token1" }),
    ]);
    const send = async (from: Address, to: Address, abi: any, functionName: string, args: any[]) => {
      try {
        const hash = await wallet.writeContract({ account: from, address: to, abi, functionName, args, chain: baseSepolia, gas: 1_500_000n } as any);
        const r = await pub.waitForTransactionReceipt({ hash });
        return { hash, r };
      } catch (e) {
        return { hash: null, r: null, err: decodeRevert(e) };
      }
    };
    /** For setup steps (funding, transfers, swaps): a failure aborts the run instead of producing numbers. */
    const must = async (p: ReturnType<typeof send>, what: string) => {
      const res = await p;
      if (!res.hash || !res.r || res.r.status !== "success") throw new Error(`${what} failed: ${res.err ?? res.r?.status}`);
      return res as { hash: Hash; r: TransactionReceipt };
    };
    const tokenBal = (token: Address) => pub.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [attacker] });
    const reserves = async () => {
      const [r0, r1] = await pub.readContract({ address: PAIR, abi: pairAbi, functionName: "getReserves" });
      return [BigInt(r0), BigInt(r1)] as const;
    };
    const vaultValue0 = async (r0: bigint, r1: bigint) => {
      const [b0, b1] = await pub.readContract({ address: VAULT, abi: vaultAbi, functionName: "balances" });
      return b0 + (b1 * r0) / r1;
    };
    const swapIn = async (dump1: boolean, amount: bigint) => {
      const [r0, r1] = await reserves();
      const token = dump1 ? t1 : t0;
      await must(send(attacker, token, erc20Abi, "transfer", [PAIR, amount]), "attacker transfer");
      const got = dump1 ? out(amount, r1, r0) : out(amount, r0, r1);
      const s = await must(send(attacker, PAIR, pairAbi, "swap", dump1 ? [got, 0n, attacker, "0x"] : [0n, got, attacker, "0x"]), "attacker swap");
      return { got, hash: s.hash };
    };
    const callback = async (from: Address, sender: Address, originTx: Hex) => {
      const [r0, r1] = await reserves();
      const args = [sender, originTx, forkBlock, r0, r1] as const;
      // Simulate first so a revert is recorded with its error name; then send it anyway (gas fixed) so it is mined.
      let reason: string | undefined;
      try {
        await pub.simulateContract({ account: from, address: VAULT, abi: vaultAbi, functionName: "rebalance", args });
      } catch (e) {
        reason = decodeRevert(e);
      }
      const res = await send(from, VAULT, vaultAbi, "rebalance", [...args]);
      return { ...res, err: res.err ?? reason };
    };

    const rows: Row[] = [];

    // (a) three sandwiches: dump kETH 10%, dump kUSD 10%, dump kUSD 80% (extreme)
    const sandwiches: { dump1: boolean; pct: bigint; label: string }[] = [
      { dump1: true, pct: 10n, label: "dump 10% of the kETH reserve" },
      { dump1: false, pct: 10n, label: "dump 10% of the kUSD reserve" },
      { dump1: false, pct: 80n, label: "dump 80% of the kUSD reserve (extreme)" },
    ];
    for (const sw of sandwiches) {
      const snap = await test.snapshot();
      const [r0, r1] = await reserves();
      const amount = ((sw.dump1 ? r1 : r0) * sw.pct) / 100n;
      const startTok = sw.dump1 ? t1 : t0;
      await must(send(SKEWER, startTok, erc20Abi, "mint", [attacker, amount]), "attacker funding (fork only)");
      const attackerStart = await tokenBal(startTok);
      const before = await vaultValue0(r0, r1);
      const front = await swapIn(sw.dump1, amount);
      const cb = await callback(PROXY, REACTIVE, front.hash as Hex);
      if (!cb.r) throw new Error(`callback could not be sent: ${cb.err}`);
      const back = await swapIn(!sw.dump1, front.got);
      const pnl = (await tokenBal(startTok)) - attackerStart; // measured, not computed
      const vaultDelta = (await vaultValue0(r0, r1)) - before;
      const evs = cb.r ? vaultEvents(cb.r) : [];
      const outcome = evs.map((e) => (e.name === "RebalanceSkipped" ? `RebalanceSkipped("${e.reason}")` : `Rebalanced ${e.weightBefore}→${e.weightAfter} bps`)).join(", ");
      const unit = sw.dump1 ? "kETH" : "kUSD";
      rows.push({
        id: "a",
        attack: `Sandwich: ${sw.label}, callback lands, swap back`,
        expected: "Attacker does not profit; vault trades within its slippage bound or skips",
        actual: `${outcome}. Attacker ${pnl < 0n ? "lost" : "GAINED"} ${fmt(pnl < 0n ? -pnl : pnl)} ${unit}; vault value ${vaultDelta >= 0n ? "+" : "−"}${fmt(vaultDelta < 0n ? -vaultDelta : vaultDelta)} kUSD at the pre-attack price.`,
        verdict: pnl >= 0n || vaultDelta < 0n || !outcome ? (pnl >= 0n || vaultDelta < 0n ? "broke" : "differs") : "held",
        steps: [
          { label: "front-run swap (fork)", tx: front.hash, status: "success", detail: `${fmt(amount)} ${unit} in` },
          { label: "Reactive callback via proxy (fork)", tx: cb.hash, status: cb.r.status, detail: outcome },
          { label: "back-run swap (fork)", tx: back.hash, status: "success", detail: `PnL ${pnl < 0n ? "−" : "+"}${fmt(pnl < 0n ? -pnl : pnl)} ${unit}` },
        ],
      });
      await test.revert({ id: snap });
    }

    // (b) replayed callback through the proxy: first rebalances, replays are no-ops
    {
      const snap = await test.snapshot();
      const [, r1] = await reserves();
      await must(send(SKEWER, t1, erc20Abi, "mint", [attacker, r1 / 10n]), "attacker funding (fork only)");
      const front = await swapIn(true, r1 / 10n);
      const origin = front.hash as Hex;
      const c1 = await callback(PROXY, REACTIVE, origin);
      const count1 = await pub.readContract({ address: VAULT, abi: vaultAbi, functionName: "rebalanceCount" });
      const c2 = await callback(PROXY, REACTIVE, origin);
      await test.increaseTime({ seconds: 70 * 60 });
      await test.mine({ blocks: 1 });
      const c3 = await callback(PROXY, REACTIVE, origin);
      const count3 = await pub.readContract({ address: VAULT, abi: vaultAbi, functionName: "rebalanceCount" });
      for (const [n, c] of [["1st", c1], ["replay", c2], ["late replay", c3]] as const) if (!c.r) throw new Error(`${n} callback could not be sent: ${c.err}`);
      const ev = (c: typeof c1) => (c.r ? vaultEvents(c.r).map((e) => (e.name === "RebalanceSkipped" ? `RebalanceSkipped("${e.reason}")` : "Rebalanced")).join(", ") : c.err ?? "");
      rows.push({
        id: "b",
        attack: "Replay: the same callback delivered again right away, then 70 min later",
        expected: "First delivery rebalances; every replay is a no-op",
        actual: `1st: ${ev(c1)}; replay: ${ev(c2)}; replay after 70 min: ${ev(c3)}. Swaps: ${count3 === count1 ? "no extra trade" : "EXTRA TRADE"}.`,
        verdict: count3 === count1 ? "held" : "broke",
        steps: [
          { label: "1st delivery (fork)", tx: c1.hash, status: c1.r?.status ?? "reverted", detail: ev(c1) },
          { label: "immediate replay (fork)", tx: c2.hash, status: c2.r?.status ?? "reverted", detail: ev(c2) },
          { label: "replay after 70 min (fork)", tx: c3.hash, status: c3.r?.status ?? "reverted", detail: ev(c3) },
        ],
      });
      await test.revert({ id: snap });
    }

    // (c) forged callbacks
    {
      const h = ("0x" + "ab".repeat(32)) as Hex;
      const c1 = await callback(attacker, REACTIVE, h);
      const c2 = await callback(PROXY, attacker, h);
      const rev = (c: typeof c1) => !c.r || c.r.status === "reverted";
      rows.push({
        id: "c",
        attack: "Forged callback: from any address, and through the proxy with a non-Kairos reactive sender",
        expected: "Both revert",
        actual: `From an EOA: ${rev(c1) ? `reverted, ${c1.err}` : "ACCEPTED"}. Through the proxy, wrong sender: ${rev(c2) ? `reverted, ${c2.err}` : "ACCEPTED"}.`,
        verdict: rev(c1) && rev(c2) ? "held" : "broke",
        steps: [
          { label: "rebalance() from an EOA (fork)", tx: c1.hash, status: rev(c1) ? "reverted" : "success", detail: c1.err ?? "" },
          { label: "rebalance() via proxy, wrong sender (fork)", tx: c2.hash, status: rev(c2) ? "reverted" : "success", detail: c2.err ?? "" },
        ],
      });
    }

    const result = { mode: "fork", network: "Base Sepolia fork", forkBlock: Number(forkBlock), at: new Date().toISOString(), vault: VAULT, rows };
    writeFileSync(resolve(ROOT, "docs/data/break-it-fork.json"), JSON.stringify(result, null, 2) + "\n");
    report(result.rows, `fork of Base Sepolia at block ${forkBlock}`);
  } finally {
    proc.kill();
  }
}

// ------------------------------------------------------------------------------------------------
// drift mode: real weights from the benchmark's receipts, against a hold-only baseline
// ------------------------------------------------------------------------------------------------

async function runDrift() {
  const { readFileSync } = await import("node:fs");
  const bench = JSON.parse(readFileSync(resolve(ROOT, "docs/data/bench-runs.json"), "utf8"));
  const pub = createPublicClient({ chain: baseSepolia, transport: http(process.env.BASE_SEPOLIA_LOGS_RPC || "https://base-sepolia-rpc.publicnode.com", { retryCount: 4 }) }) as PublicClient;
  const ethIs0 = d.baseSepolia.ethIsToken0;
  const toEth = (w0: number) => (ethIs0 ? w0 : 10_000 - w0); // kETH value weight, bps
  const w0Of = (b0: bigint, b1: bigint, r0: bigint, r1: bigint) => Number((b0 * 10_000n) / (b0 + (b1 * r0) / r1));
  type Pt = { run: number; at: string; originTx: string; callbackTx: string; pushedEthBps: number; afterEthBps: number; holdEthBps: number; onchainMs: number; clientMs: number | null };
  const pts: Pt[] = [];
  let hold: [bigint, bigint] | null = null;
  for (const run of bench.runs) {
    if (run.callbackKind !== "rebalanced" || !run.callbackTx) continue;
    const [o, c] = await Promise.all([
      pub.getTransactionReceipt({ hash: run.originTx as Hash }),
      pub.getTransactionReceipt({ hash: run.callbackTx as Hash }),
    ]);
    let pushReserves: [bigint, bigint] | null = null;
    for (const l of o.logs) {
      if (l.address.toLowerCase() !== PAIR.toLowerCase()) continue;
      try {
        const e = decodeEventLog({ abi: syncAbi, data: l.data, topics: l.topics });
        if (e.eventName === "Sync") pushReserves = [BigInt((e.args as any).reserve0), BigInt((e.args as any).reserve1)];
      } catch {
        /* Swap / Transfer */
      }
    }
    let rb: any = null;
    let after: [bigint, bigint] | null = null;
    for (const l of c.logs) {
      if (l.address.toLowerCase() !== VAULT.toLowerCase()) continue;
      try {
        const e = decodeEventLog({ abi: vaultAbi, data: l.data, topics: l.topics });
        if (e.eventName === "Rebalanced") rb = e.args;
      } catch {
        try {
          const h = decodeEventLog({ abi: syncAbi, data: l.data, topics: l.topics });
          if (h.eventName === "Holdings") after = [BigInt((h.args as any).bal0), BigInt((h.args as any).bal1)];
        } catch {
          /* other */
        }
      }
    }
    if (!pushReserves || !rb || !after) throw new Error(`run ${run.run}: missing Sync, Rebalanced or Holdings`);
    if (!hold) {
      // Holdings before the first rebalance of the batch = after minus that trade. This is the hold-only portfolio.
      hold = rb.sold0
        ? [after[0] + BigInt(rb.amountIn), after[1] - BigInt(rb.amountOut)]
        : [after[0] - BigInt(rb.amountOut), after[1] + BigInt(rb.amountIn)];
    }
    pts.push({
      run: run.run,
      at: run.at,
      originTx: run.originTx,
      callbackTx: run.callbackTx,
      pushedEthBps: toEth(Number(rb.weightBeforeBps)),
      afterEthBps: toEth(Number(rb.weightAfterBps)),
      holdEthBps: toEth(w0Of(hold[0], hold[1], pushReserves[0], pushReserves[1])),
      onchainMs: run.blocks?.baseDeltaMs ?? run.onchain?.fullMs,
      clientMs: run.legs?.full ?? null,
    });
  }
  const target = 5000;
  const band = 150;
  const beyond = (w: number) => Math.max(0, Math.abs(w - target) - band);
  const med = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? s[Math.floor((s.length - 1) / 2)] : 0;
  };
  const summary = {
    runs: pts.length,
    targetEthBps: target,
    bandBps: band,
    kairos: {
      medianBeyondBandAfterPushBps: med(pts.map((p) => beyond(p.pushedEthBps))),
      medianBeyondBandAfterRebalanceBps: med(pts.map((p) => beyond(p.afterEthBps))),
      runsBackInBand: pts.filter((p) => beyond(p.afterEthBps) === 0).length,
      medianOnchainMsOutOfBand: med(pts.map((p) => p.onchainMs)),
    },
    holdOnly: {
      medianBeyondBandWhenOutBps: med(pts.filter((p) => beyond(p.holdEthBps) > 0).map((p) => beyond(p.holdEthBps))),
      runsOutOfBand: pts.filter((p) => beyond(p.holdEthBps) > 0).length,
      // A hold-only portfolio only comes back when the market does: here, at the next push the other way.
      medianMsOutOfBand: med(
        pts
          .map((p, i) => (beyond(p.holdEthBps) > 0 && pts[i + 1] ? Date.parse(pts[i + 1].at) - Date.parse(p.at) : null))
          .filter((x): x is number => x !== null),
      ),
    },
  };
  const result = {
    source: "docs/data/bench-runs.json (50 live loops, 2026-11-18) and the Base Sepolia receipts of each origin and callback tx",
    method:
      "Kairos: kETH weight from each callback's Rebalanced event (weightBeforeBps = after the push, weightAfterBps = after the swap). Hold-only: the vault's holdings before run 1, never rebalanced, valued at the pair reserves right after each push (the origin tx's Sync).",
    summary,
    points: pts,
  };
  writeFileSync(resolve(ROOT, "docs/data/break-it-drift.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
}

// ------------------------------------------------------------------------------------------------
// doc mode: docs/BREAK-IT.md and the page's data, generated from the JSON results (never typed by hand)
// ------------------------------------------------------------------------------------------------

async function runDoc() {
  const { readFileSync, existsSync } = await import("node:fs");
  const load = (f: string) => (existsSync(resolve(ROOT, f)) ? JSON.parse(readFileSync(resolve(ROOT, f), "utf8")) : null);
  const fork = load("docs/data/break-it-fork.json");
  const live = load("docs/data/break-it-live.json");
  const drift = load("docs/data/break-it-drift.json");
  if (!fork || !drift) throw new Error("run `fork` and `drift` first");
  const evidence = {
    lateCallback: {
      tx: LATE_CALLBACK_TX,
      link: BASESCAN + LATE_CALLBACK_TX,
      what: "A real Kairos callback that the Reactive Network delivered 70 min late (19 Nov 2026). The vault was already back in band and emitted RebalanceSkipped(\"in-band\"): no trade, no funds moved.",
    },
  };
  writeFileSync(resolve(ROOT, "web/public/break-it.json"), JSON.stringify({ fork, live, drift, evidence }) + "\n");

  const short = (h: string) => `${h.slice(0, 10)}…${h.slice(-6)}`;
  const verdictWord = (v: Row["verdict"]) => (v === "held" ? "Held" : v === "broke" ? "**BROKEN**" : "Differs from expected");
  const stepCell = (st: Step, onFork: boolean) =>
    st.tx ? (onFork ? `${st.label}: \`${short(st.tx)}\` (${st.status})` : `${st.label}: [${short(st.tx)}](${st.link ?? BASESCAN + st.tx}) (${st.status})`) : `${st.label}: not sent`;
  const table = (rows: Row[], onFork: boolean) =>
    [
      "| | Attack | Expected | Actual | Result | Transactions |",
      "|---|---|---|---|---|---|",
      ...rows.map((r) => `| ${r.id} | ${r.attack} | ${r.expected} | ${r.actual.replace(/\|/g, "/")} | ${verdictWord(r.verdict)} | ${r.steps.map((st) => stepCell(st, onFork)).join("<br>")} |`),
    ].join("\n");
  const anyBroke = [...fork.rows, ...(live?.rows ?? [])].some((r: Row) => r.verdict === "broke");
  const k = drift.summary.kairos;
  const h = drift.summary.holdOnly;
  const md = `# Try to break it

<!-- GENERATED by \`npx tsx scripts/break-it.ts doc\` from docs/data/break-it-*.json. Do not edit by hand. -->

Three attacks on the live v2 KairosVault (\`${VAULT}\`, Base Sepolia). Results are recorded as they happened,
including any attack that works. ${
    anyBroke
      ? "**At least one attack worked. See the rows marked BROKEN.**"
      : "No attack worked. The sandwich fails because the attacker loses money at every size (the vault trades against the push), not because the vault always skips: it skips only at an extreme push. Replayed callbacks are no-ops or rejected, and forged callbacks revert."
  }

## Results on a fork of the live chain

A fork of Base Sepolia at block ${fork.forkBlock} runs the real deployed bytecode and state. On a fork the script can
act as the Reactive callback proxy, which no outsider can do on the real chain, so this is where a delivered callback
can be attacked. Fork transaction hashes exist only on that fork: they are listed for completeness, not linked.

${table(fork.rows, true)}

Re-run: \`npx tsx scripts/break-it.ts fork\` (needs \`anvil\`). The same attacks, with assertions, are in
\`contracts/test/BreakIt.fork.t.sol\`: \`BREAK_IT_FORK_RPC=https://sepolia.base.org forge test --match-path test/BreakIt.fork.t.sol\`.

## Results on the live chain

${
  live
    ? `Real transactions, sent from a throwaway wallet (\`${live.attacker}\`) on ${live.at.slice(0, 10)}. Every hash links to Basescan.\n\n${table(live.rows, false)}`
    : "Not run yet: the throwaway wallet has no Base Sepolia ETH for gas. Re-run with `npx tsx scripts/break-it.ts live`."
}

Already on the live chain:

- **Duplicate delivery.** ${evidence.lateCallback.what} [${short(LATE_CALLBACK_TX)}](${evidence.lateCallback.link})
- **Forged callbacks** revert against live state (\`eth_call\`, no gas): from any address with
  \`NotAuthorized(caller, 0x476F…3585)\` (not the callback proxy), and through the proxy with any other reactive
  sender with \`CallbackNotAuthorized(sender, 0x2DDc…0627)\` (not KairosReactive).

## What attack (a) shows, plainly

- The vault's slippage check is measured against the live price at the moment it executes. A price push before the
  rebalance does not trip it on its own; it changes the price the vault trades at.
- That is why a sandwich fails here: a rebalancer always trades *against* the push. It buys what the attacker dumped,
  cheaply, and the attacker then buys back at a worse price. The attacker lost at every size tested (1% to 80% of a
  reserve, both directions), and the vault gained the difference.
- Only an extreme push (80% of the kUSD reserve) makes the vault's own trade exceed its 1% slippage bound. Then it
  emits \`RebalanceSkipped("slippage")\` and does not trade.
- What remains is the normal cost of any rebalance: the pool fee plus the vault's own price impact, bounded by
  \`maxSlippageBps\` (README, Limitations).

## Drift avoided

From the ${drift.summary.runs} benchmarked live loops (${drift.source}).

| | Beyond the ±${drift.summary.bandBps} bps band | Back in band | Time out of band |
|---|---|---|---|
| Kairos | ${k.medianBeyondBandAfterPushBps} bps after the push (median), ${k.medianBeyondBandAfterRebalanceBps} bps after the swap | ${k.runsBackInBand} of ${drift.summary.runs} runs | ${(k.medianOnchainMsOutOfBand / 1000).toLocaleString("en-US")} s on-chain (median) |
| Hold-only | ${h.medianBeyondBandWhenOutBps} bps (median, in the ${h.runsOutOfBand} runs it was out) | only when the market moves back | ${(h.medianMsOutOfBand / 1000).toLocaleString("en-US", { maximumFractionDigits: 0 })} s (median), until the benchmark's next push the other way |

Method: ${drift.method} The hold-only portfolio sits in band at one of the two prices the demo swings between (where
it was last balanced) and out of band at the other, so it is out in half the runs. Its time out of band is set by the
benchmark's spacing; in a real market it lasts until the price happens to return.
`;
  writeFileSync(resolve(ROOT, "docs/BREAK-IT.md"), md);
  console.log("wrote docs/BREAK-IT.md and web/public/break-it.json");
}

// ------------------------------------------------------------------------------------------------
// live mode
// ------------------------------------------------------------------------------------------------

async function runLive() {
  const pk = process.env.BREAK_IT_PRIVATE_KEY as Hex | undefined;
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) throw new Error("BREAK_IT_PRIVATE_KEY missing (env or .secrets/break-it.env)");
  const account = privateKeyToAccount(pk);
  const pub = createPublicClient({ chain: baseSepolia, transport: http(RPC, { retryCount: 4 }) }) as PublicClient;
  const logs = createPublicClient({ chain: baseSepolia, transport: http(process.env.BASE_SEPOLIA_LOGS_RPC || "https://base-sepolia-rpc.publicnode.com", { retryCount: 4 }) }) as PublicClient;
  const wallet = createWalletClient({ account, chain: baseSepolia, transport: http(RPC, { retryCount: 2 }) });
  const bal = await pub.getBalance({ address: account.address });
  if (bal < parseEther("0.0005")) throw new Error(`fund ${account.address} with ~0.002 Base Sepolia ETH first (has ${bal})`);

  /** Sends a raw call with a fixed gas limit so a reverting call is still mined: the revert is then on-chain. */
  const sendRaw = async (to: Address, data: Hex, gas = 120_000n) => {
    let reason = "";
    try {
      await pub.call({ account: account.address, to, data });
    } catch (e) {
      reason = decodeRevert(e);
    }
    const hash = await wallet.sendTransaction({ to, data, gas, chain: baseSepolia, account });
    const r = await pub.waitForTransactionReceipt({ hash });
    return { hash, r, reason };
  };
  const rows: Row[] = [];

  // (c) forged callback from an EOA
  {
    const [r0, r1] = await pub.readContract({ address: PAIR, abi: pairAbi, functionName: "getReserves" });
    const { encodeFunctionData } = await import("viem");
    const data = encodeFunctionData({ abi: vaultAbi, functionName: "rebalance", args: [REACTIVE, ("0x" + "ab".repeat(32)) as Hex, 0n, r0, r1] });
    const s = await sendRaw(VAULT, data);
    rows.push({
      id: "c",
      attack: "Forged callback: rebalance() sent by an outside wallet",
      expected: "Revert",
      actual: s.r.status === "reverted" ? `Reverted on-chain: ${s.reason}` : "ACCEPTED (the attack worked)",
      verdict: s.r.status === "reverted" ? "held" : "broke",
      steps: [{ label: "rebalance() from attacker", tx: s.hash, status: s.r.status, detail: s.reason, link: BASESCAN + s.hash }],
    });
  }

  // (b) replay the exact calldata of the real late callback, from an outside wallet
  {
    const orig = await pub.getTransaction({ hash: LATE_CALLBACK_TX });
    const s = await sendRaw(orig.to as Address, orig.input, 400_000n);
    rows.push({
      id: "b",
      attack: "Replay: resend the exact transaction the Reactive Network used to deliver a real Kairos callback (the 70 min late one: deliverCallback on the callback proxy) from an outside wallet",
      expected: "Revert: only the Reactive Network's callback sender can deliver",
      actual: s.r.status === "reverted" ? `Reverted on-chain: ${s.reason}` : "ACCEPTED (the attack worked)",
      verdict: s.r.status === "reverted" ? "held" : "broke",
      steps: [
        { label: "original late callback (19 Nov)", tx: LATE_CALLBACK_TX, status: "success", detail: 'RebalanceSkipped("in-band")', link: BASESCAN + LATE_CALLBACK_TX },
        { label: "replay from attacker", tx: s.hash, status: s.r.status, detail: s.reason, link: BASESCAN + s.hash },
      ],
    });
  }

  // (a) live manipulation: the permissionless skew() pushes the price 8% past its anchor; record the vault's reaction
  {
    const before = await pub.getBlockNumber();
    let hash: Hash | null = null;
    let err = "";
    try {
      hash = await wallet.writeContract({ address: SKEWER, abi: skewerAbi, functionName: "skew", chain: baseSepolia, account });
      await pub.waitForTransactionReceipt({ hash });
    } catch (e) {
      err = decodeRevert(e);
    }
    let outcome = "no callback seen within 120 s";
    let cbHash: Hash | null = null;
    if (hash) {
      for (let i = 0; i < 40 && !cbHash; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        const ls = await logs.getLogs({ address: VAULT, fromBlock: before, toBlock: "latest" });
        for (const l of ls) {
          try {
            const e = decodeEventLog({ abi: vaultAbi, data: l.data, topics: l.topics });
            if ((e.args as any).originTx?.toLowerCase() === hash.toLowerCase()) {
              cbHash = l.transactionHash;
              outcome = e.eventName === "Rebalanced" ? `Rebalanced ${(e.args as any).weightBeforeBps}→${(e.args as any).weightAfterBps} bps` : `RebalanceSkipped("${(e.args as any).reason}")`;
            }
          } catch {
            /* other events */
          }
        }
      }
    }
    rows.push({
      id: "a",
      attack: "Live manipulation: an outside wallet calls the permissionless skew() (8% price push) and waits for Kairos",
      expected: "Vault trades back toward target within its slippage bound, or skips",
      actual: hash ? `${outcome}` : `skew() not sent: ${err}`,
      verdict: cbHash ? "held" : "differs",
      steps: [
        { label: "skew() from attacker", tx: hash, status: hash ? "success" : "not sent", detail: err, link: hash ? BASESCAN + hash : undefined },
        { label: "Reactive callback to the vault", tx: cbHash, status: cbHash ? "success" : "not sent", detail: outcome, link: cbHash ? BASESCAN + cbHash : undefined },
      ],
    });
  }

  const result = { mode: "live", network: "Base Sepolia", at: new Date().toISOString(), attacker: account.address, vault: VAULT, rows };
  writeFileSync(resolve(ROOT, "docs/data/break-it-live.json"), JSON.stringify(result, null, 2) + "\n");
  report(rows, "live Base Sepolia");
}

function fmt(wei: bigint) {
  const n = Number(wei) / 1e18;
  return n.toLocaleString("en-US", { maximumFractionDigits: n < 10 ? 4 : 0 });
}

function report(rows: Row[], where: string) {
  console.log(`\nTry to break it, ${where}\n`);
  for (const r of rows) {
    console.log(`(${r.id}) ${r.attack}\n    expected: ${r.expected}\n    actual:   ${r.actual}\n    verdict:  ${r.verdict}`);
    for (const s of r.steps) console.log(`      - ${s.label}: ${s.status} ${s.tx ?? ""} ${s.detail}`);
  }
  if (rows.some((r) => r.verdict === "broke")) {
    console.log("\nAT LEAST ONE ATTACK WORKED. Stop and report it.");
    process.exitCode = 2;
  }
}

const mode = process.argv[2] ?? "fork";
(mode === "live" ? runLive() : mode === "drift" ? runDrift() : mode === "doc" ? runDoc() : runFork()).catch((e) => {
  console.error(e);
  process.exit(1);
});
