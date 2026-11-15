import { decodeAbiParameters, keccak256, toHex, type Address } from "viem";

const T_SYNC = keccak256(toHex("Sync(uint112,uint112)"));
const T_HOLD = keccak256(toHex("Holdings(uint256,uint256)"));
const T_REB = keccak256(toHex("Rebalanced(bytes32,uint256,bool,uint256,uint256,uint256,uint256,uint256)"));

export type RawLog = {
  address: Address;
  topics: readonly `0x${string}`[];
  data: `0x${string}`;
  blockNumber: bigint;
  logIndex: number;
  transactionHash: `0x${string}`;
};

export type BandPoint = { block: number; w: number; kind: "sync" | "rebalance" };

const u2 = (data: `0x${string}`) =>
  decodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], data) as unknown as [bigint, bigint];
const weight = (h0: bigint, h1: bigint, r0: bigint, r1: bigint) => {
  if (r0 === 0n) return 0;
  const v0 = (h0 * r1) / r0;
  const t = v0 + h1;
  return t === 0n ? 0 : Number((v0 * 10_000n) / t);
};

/**
 * Replays the vault's token0 weight from pair Sync + vault Holdings/Rebalanced logs.
 * Every change to the vault's balances emits Holdings, so the holdings before the window are the current
 * balances if no Holdings log is in the window, or else the first Holdings log adjusted back by its trade.
 * A rebalance tx emits Sync before Holdings; that Sync is priced with the tx's post-trade holdings.
 */
export function replayBand(
  logs: RawLog[],
  pair: Address,
  vault: Address,
  current: { bal0: bigint; bal1: bigint },
): BandPoint[] {
  const isPair = (l: RawLog) => l.address.toLowerCase() === pair.toLowerCase();
  const isVault = (l: RawLog) => l.address.toLowerCase() === vault.toLowerCase();
  const evs = [...logs].sort((a, b) => Number(a.blockNumber - b.blockNumber) || a.logIndex - b.logIndex);

  let h0 = current.bal0;
  let h1 = current.bal1;
  const firstHold = evs.find((l) => isVault(l) && l.topics[0] === T_HOLD);
  if (firstHold) {
    [h0, h1] = u2(firstHold.data);
    const reb = evs.find((l) => isVault(l) && l.topics[0] === T_REB && l.transactionHash === firstHold.transactionHash);
    if (reb) {
      const [, sold0, amountIn, amountOut] = decodeAbiParameters(
        [{ type: "uint256" }, { type: "bool" }, { type: "uint256" }, { type: "uint256" }],
        reb.data,
      ) as unknown as [bigint, boolean, bigint, bigint];
      if (sold0) {
        h0 += amountIn;
        h1 -= amountOut;
      } else {
        h1 += amountIn;
        h0 -= amountOut;
      }
    }
  }

  const holdByTx = new Map<string, [bigint, bigint]>();
  const rebTx = new Set<string>();
  for (const l of evs) {
    if (!isVault(l)) continue;
    if (l.topics[0] === T_HOLD) holdByTx.set(l.transactionHash, u2(l.data));
    if (l.topics[0] === T_REB) rebTx.add(l.transactionHash);
  }

  const pts: BandPoint[] = [];
  for (const l of evs) {
    if (isVault(l) && l.topics[0] === T_HOLD) {
      [h0, h1] = u2(l.data);
    } else if (isPair(l) && l.topics[0] === T_SYNC) {
      const [r0, r1] = u2(l.data);
      const post = holdByTx.get(l.transactionHash);
      if (rebTx.has(l.transactionHash) && post) {
        pts.push({ block: Number(l.blockNumber), w: weight(post[0], post[1], r0, r1), kind: "rebalance" });
      } else {
        pts.push({ block: Number(l.blockNumber), w: weight(h0, h1, r0, r1), kind: "sync" });
      }
    }
  }
  return pts;
}
