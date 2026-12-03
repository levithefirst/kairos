import type { VercelRequest, VercelResponse } from "@vercel/node";
import { parseAbi, parseAbiItem } from "viem";
import { getClients, send } from "./_lib.js";
import { v3 } from "../shared/v3.gen.js";

const CHAINLINK_ETH_USD_PROXY = "0x4aDC67696bA383F43DD60A9e78F2C97Fbbfc7cb1";
const feedAbi = parseAbi(["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)"]);
const vaultAbi = parseAbi([
  "function policy() view returns (uint16 targetWeightBps, uint16 bandBps, uint16 maxSlippageBps, uint16 maxTradeBps, uint32 cooldownSec, uint32 maxPriceAgeSec, uint16 maxDeviationBps)",
  "function currentWeightBps() view returns (uint256)",
  "function rebalanceCount() view returns (uint256)",
  "function lastRebalanceAt() view returns (uint256)",
  "function balances() view returns (uint256, uint256)",
]);
const rebalanced = parseAbiItem(
  "event Rebalanced(bytes32 indexed originTx, uint256 originBlock, bool soldEth, uint256 amountIn, uint256 amountOut, uint256 weightBeforeBps, uint256 weightAfterBps, int256 price, uint256 timestamp)",
);

/** GET /api/v3: live Chainlink ETH/USD answer and the v3 vault's band, weight and latest rebalance. Read-only. */
export default async function handler(_req: VercelRequest, res: VercelResponse) {
  const c = getClients();
  try {
    const [round, block] = await Promise.all([
      c.base.readContract({ address: CHAINLINK_ETH_USD_PROXY, abi: feedAbi, functionName: "latestRoundData" }),
      c.base.getBlock(),
    ]);
    const oracle = { answer: Number(round[1]) / 1e8, roundId: round[0].toString(), updatedAt: Number(round[3]), now: Number(block.timestamp) };
    if (!v3) return send(res, 200, { ok: true, deployed: false, oracle }, "s-maxage=5");

    const [policy, weightBps, count, lastAt, bals, head] = await Promise.all([
      c.base.readContract({ address: v3.vault, abi: vaultAbi, functionName: "policy" }),
      c.base.readContract({ address: v3.vault, abi: vaultAbi, functionName: "currentWeightBps" }),
      c.base.readContract({ address: v3.vault, abi: vaultAbi, functionName: "rebalanceCount" }),
      c.base.readContract({ address: v3.vault, abi: vaultAbi, functionName: "lastRebalanceAt" }),
      c.base.readContract({ address: v3.vault, abi: vaultAbi, functionName: "balances" }),
      c.baseLogs.getBlockNumber(),
    ]);
    // Latest rebalance from the last ~2 hours of blocks (the page falls back to the recorded loops for older ones).
    const from = head - (c.baseLogsMaxRange - 1n);
    const logs = await c.baseLogs
      .getLogs({ address: v3.vault, event: rebalanced, fromBlock: from > 0n ? from : 0n, toBlock: head })
      .catch(() => []);
    const l = logs.at(-1);
    send(
      res,
      200,
      {
        ok: true,
        deployed: true,
        oracle,
        vault: {
          address: v3.vault,
          targetWeightBps: policy[0],
          bandBps: policy[1],
          maxPriceAgeSec: policy[5],
          maxDeviationBps: policy[6],
          weightBps: Number(weightBps),
          rebalanceCount: Number(count),
          lastRebalanceAt: Number(lastAt),
          ethBal: Number(bals[0]) / 1e18,
          usdBal: Number(bals[1]) / 1e18,
        },
        lastRebalance: l
          ? {
              callbackTx: l.transactionHash,
              originTx: l.args.originTx,
              soldEth: l.args.soldEth,
              weightBeforeBps: Number(l.args.weightBeforeBps),
              weightAfterBps: Number(l.args.weightAfterBps),
              price: Number(l.args.price) / 1e8,
              timestamp: Number(l.args.timestamp),
            }
          : null,
      },
      "s-maxage=5",
    );
  } catch (e) {
    send(res, 502, { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : "read failed" });
  }
}
