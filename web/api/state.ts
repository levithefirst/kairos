import type { VercelRequest, VercelResponse } from "@vercel/node";
import { formatEther, type Address } from "viem";
import { getClients, getDeployments, recoveryStatus, relayIdle, send } from "./_lib.js";
import { privateKeyToAccount } from "viem/accounts";

let relayerAddr: Address | null | undefined;
/** Address of the configured relayer key (derived once; the key itself never leaves this function's process). */
function relayerAddress(): Address | null {
  if (relayerAddr !== undefined) return relayerAddr;
  const pk = process.env.RELAYER_PRIVATE_KEY;
  relayerAddr = pk && /^0x[0-9a-fA-F]{64}$/.test(pk) ? privateKeyToAccount(pk as `0x${string}`).address : (getDeployments()?.relayer ?? null);
  return relayerAddr;
}
import { erc20Abi, pairAbi, payableServiceAbi, reactiveAbi, skewerAbi, vaultAbi } from "../shared/abi.js";
import { CALLBACK_PROXY, SYSTEM_CONTRACT } from "../shared/chains.js";
import { recentLoops, type LoopStatus } from "../shared/loops.js";
import { replayBand, type RawLog } from "../shared/band.js";

const loopCache = new Map<string, LoopStatus>();
const BAND_WINDOW_BLOCKS = 1500n; // ≈ 5 minutes of Base Sepolia blocks

/** GET /api/state: one aggregated read of both chains for the page. */
export default async function handler(_req: VercelRequest, res: VercelResponse) {
  const d = getDeployments();
  if (!d) return send(res, 200, { ok: false, deployed: false }, "s-maxage=5");
  const c = getClients();
  const b = d.baseSepolia;
  const v = b.vault;
  const r = d.lasna.reactive;
  const t0 = b.ethIsToken0 ? b.kETH : b.kUSD;
  const t1 = b.ethIsToken0 ? b.kUSD : b.kETH;
  try {
    const bc = c.base;
    const lc = c.lasna;
    const [
      reserves, bal0, bal1, vPolicy, rebalanceCount, lastRebalanceAt, vPaused, weightBps,
      vEth, vRes, vDebt, nextSkewAt, spot, anchor, block,
      rEth, rRes, rDebt, pending, requestCount, rPolicy, rPaused, relayerBal, shares, pendingSince, lasnaBlock,
    ] = await Promise.all([
      bc.readContract({ address: b.pair, abi: pairAbi, functionName: "getReserves" }),
      bc.readContract({ address: t0, abi: erc20Abi, functionName: "balanceOf", args: [v] }),
      bc.readContract({ address: t1, abi: erc20Abi, functionName: "balanceOf", args: [v] }),
      bc.readContract({ address: v, abi: vaultAbi, functionName: "policy" }),
      bc.readContract({ address: v, abi: vaultAbi, functionName: "rebalanceCount" }),
      bc.readContract({ address: v, abi: vaultAbi, functionName: "lastRebalanceAt" }),
      bc.readContract({ address: v, abi: vaultAbi, functionName: "paused" }),
      bc.readContract({ address: v, abi: vaultAbi, functionName: "currentWeightBps" }),
      bc.getBalance({ address: v }),
      bc.readContract({ address: CALLBACK_PROXY, abi: payableServiceAbi, functionName: "reserves", args: [v] }),
      bc.readContract({ address: CALLBACK_PROXY, abi: payableServiceAbi, functionName: "debt", args: [v] }),
      bc.readContract({ address: b.skewer, abi: skewerAbi, functionName: "nextSkewAt" }),
      bc.readContract({ address: b.skewer, abi: skewerAbi, functionName: "spotPriceWad" }),
      bc.readContract({ address: b.skewer, abi: skewerAbi, functionName: "anchorPriceWad" }),
      bc.getBlock(),
      lc.getBalance({ address: r }),
      lc.readContract({ address: SYSTEM_CONTRACT, abi: payableServiceAbi, functionName: "reserves", args: [r] }),
      lc.readContract({ address: SYSTEM_CONTRACT, abi: payableServiceAbi, functionName: "debt", args: [r] }),
      lc.readContract({ address: r, abi: reactiveAbi, functionName: "pending" }),
      lc.readContract({ address: r, abi: reactiveAbi, functionName: "requestCount" }),
      lc.readContract({ address: r, abi: reactiveAbi, functionName: "policy" }),
      lc.readContract({ address: r, abi: reactiveAbi, functionName: "paused" }),
      // Check the account behind the key this deployment actually uses (not just the address on record).
      relayerAddress() ? bc.getBalance({ address: relayerAddress()! }) : Promise.resolve(null),
      bc.readContract({ address: v, abi: vaultAbi, functionName: "totalSupply" }).catch(() => null),
      lc.readContract({ address: r, abi: reactiveAbi, functionName: "pendingSince" }).catch(() => 0n),
      lc.getBlock().catch(() => null),
    ]);
    let guest = guestStatus(
      relayerBal as bigint | null,
      (vEth as bigint) + (vRes as bigint),
      vDebt as bigint,
      (rEth as bigint) + (rRes as bigint),
      rDebt as bigint,
    );

    const [loops, band] = await Promise.all([
      recentLoops(c, d, 8, loopCache).catch(() => [] as LoopStatus[]),
      bandSeries(block.number, bal0 as bigint, bal1 as bigint).catch(() => null),
    ]);

    const [r0, r1, lastSyncAt] = reserves as readonly [bigint, bigint, number];
    const vp = vPolicy as readonly [number, number, number, number, number];
    const rp = rPolicy as readonly [number, number, number, number, bigint];
    const idle = Boolean(pending) && Number(requestCount) > Number(rebalanceCount) ? await relayIdle(c, block.number) : false;
    const recovery = recoveryStatus({
      requestCount: Number(requestCount), rebalanceCount: Number(rebalanceCount), relayIdle: idle,
      weightBps: Number(weightBps), targetBps: vp[0], bandBps: vp[1], paused: !!vPaused || !!rPaused,
      pending: !!pending, pendingSince: Number(pendingSince), pendingTimeoutSec: rp[3],
      lasnaNow: lasnaBlock ? Number(lasnaBlock.timestamp) : null, baseNow: Number(block.timestamp), lastSyncAt: Number(lastSyncAt),
    });
    if (guest.available && recovery.relayStalled) {
      guest = {
        available: false,
        reason: "relay-stalled",
        message:
          "The guest button is resting: Kairos's last callback was never delivered and the Reactive Network has sent no callbacks to Base Sepolia for 5+ minutes. It re-opens by itself when deliveries resume.",
      };
    }
    send(
      res,
      200,
      {
        ok: true,
        deployed: true,
        now: Number(block.timestamp),
        baseBlock: Number(block.number),
        pair: { reserve0: r0, reserve1: r1, priceWad: spot, anchorWad: anchor },
        vault: {
          bal0, bal1, weightBps: Number(weightBps), rebalanceCount: Number(rebalanceCount),
          lastRebalanceAt: Number(lastRebalanceAt), paused: vPaused,
          policy: { targetWeightBps: vp[0], bandBps: vp[1], maxSlippageBps: vp[2], maxTradeBps: vp[3], cooldownSec: vp[4] },
        },
        reactive: {
          pending, pendingSince: Number(pendingSince), lasnaNow: lasnaBlock ? Number(lasnaBlock.timestamp) : null,
          requestCount: Number(requestCount), paused: rPaused,
          policy: { targetWeightBps: rp[0], bandBps: rp[1], cooldownSec: rp[2], pendingTimeoutSec: rp[3], minTradeValue: rp[4] },
        },
        health: {
          vault: { balance: formatEther(vEth), reserves: formatEther(vRes as bigint), debt: formatEther(vDebt as bigint) },
          reactive: { balance: formatEther(rEth), reserves: formatEther(rRes as bigint), debt: formatEther(rDebt as bigint) },
          relayer: relayerBal === null ? null : formatEther(relayerBal as bigint),
          relayerAddress: relayerAddress(),
        },
        skewer: { nextSkewAt: Number(nextSkewAt) },
        shares: shares === null ? null : { totalSupply: shares },
        guest,
        recovery,
        loops,
        band,
      },
      "s-maxage=1, stale-while-revalidate=5",
    );
  } catch (e: any) {
    send(res, 502, { ok: false, deployed: true, error: e?.shortMessage || String(e) }, "s-maxage=1");
  }

  /** Vault token0 weight over the last ~5 minutes, replayed from pair Sync + vault Holdings logs. */
  async function bandSeries(latest: bigint, b0Now: bigint, b1Now: bigint) {
    const from = latest - BAND_WINDOW_BLOCKS;
    const logs = (await c.baseLogs.getLogs({ address: [b.pair, v], fromBlock: from, toBlock: latest })) as unknown as RawLog[];
    const points = replayBand(logs, b.pair, v, { bal0: b0Now, bal1: b1Now });
    return { fromBlock: Number(from), toBlock: Number(latest), blockMs: 200, points };
  }
}

/**
 * Whether the guest button can run a full loop right now, and if not, a friendly reason. Floors match
 * scripts/balances.ts and the relayer floor in api/skew.ts.
 */
function guestStatus(relayer: bigint | null, vaultFunds: bigint, vaultDebt: bigint, reactiveFunds: bigint, reactiveDebt: bigint) {
  if (!process.env.RELAYER_PRIVATE_KEY) return { available: false, reason: "relayer-off", message: "The guest button is off on this deployment." };
  if (relayer !== null && relayer < 2_000_000_000_000_000n)
    return { available: false, reason: "relayer-low", message: "The guest button is resting: its testnet gas wallet is low and is being topped up." };
  if (reactiveDebt > 0n || reactiveFunds < 2_000_000_000_000_000_000n) // GUEST_LREACT_FLOOR in api/skew.ts
    return { available: false, reason: "reactive-low", message: "The reactive contract is being topped up with lREACT, so loops are paused for a moment." };
  if (vaultDebt > 0n || vaultFunds < 1_000_000_000_000_000n)
    return { available: false, reason: "vault-low", message: "The vault's callback fees are being topped up, so loops are paused for a moment." };
  return { available: true, reason: "ok", message: "" };
}
