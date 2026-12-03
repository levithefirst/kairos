// Fetches the raw on-chain events behind docs/VALUE.md and the /value page. Read-only, public RPCs, no keys.
//   npx tsx scripts/value-fetch.ts   ->  docs/data/value-raw.json
// Sources: v2 vault + keeper vault events, the kETH/kUSD pair's Sync, the skewer's Skewed, and the Chainlink
// ETH/USD aggregator's AnswerUpdated (Base Sepolia). Block timestamps come from eth_getBlockByNumber.
import { createPublicClient, http, parseAbiItem, getAbiItem, type Address, type Log } from "viem";
import { writeFileSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dep = JSON.parse(readFileSync(resolve(ROOT, "deployments/base-sepolia.json"), "utf8"));
const RPC = process.env.BASE_SEPOLIA_LOGS_RPC || "https://base-sepolia-rpc.publicnode.com";
const RANGE = BigInt(process.env.BASE_SEPOLIA_LOGS_MAX_RANGE_VALUE || "50000");
const client = createPublicClient({ transport: http(RPC, { retryCount: 5, retryDelay: 400, timeout: 30000 }) });

const CL_PROXY = "0x4aDC67696bA383F43DD60A9e78F2C97Fbbfc7cb1" as Address; // Chainlink ETH/USD, Base Sepolia (proxy)
const proxyAbi = [
  parseAbiItem("function aggregator() view returns (address)"),
  parseAbiItem("function description() view returns (string)"),
  parseAbiItem("function decimals() view returns (uint8)"),
  parseAbiItem("function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)"),
] as const;

const E = {
  sync: parseAbiItem("event Sync(uint112 reserve0, uint112 reserve1)"),
  rebalanced: parseAbiItem("event Rebalanced(bytes32 indexed originTx, uint256 originBlock, bool sold0, uint256 amountIn, uint256 amountOut, uint256 weightBeforeBps, uint256 weightAfterBps, uint256 timestamp)"),
  skipped: parseAbiItem("event RebalanceSkipped(bytes32 indexed originTx, string reason)"),
  holdings: parseAbiItem("event Holdings(uint256 bal0, uint256 bal1)"),
  deposit: parseAbiItem("event Deposit(address indexed sender, address indexed receiver, uint256 amount0, uint256 amount1, uint256 shares)"),
  withdraw: parseAbiItem("event Withdraw(address indexed owner, address indexed receiver, uint256 amount0, uint256 amount1, uint256 shares)"),
  policy: parseAbiItem("event PolicyUpdated((uint16 targetWeightBps, uint16 bandBps, uint16 maxSlippageBps, uint16 maxTradeBps, uint32 cooldownSec) policy)"),
  skewed: parseAbiItem("event Skewed(bool down, uint256 amountIn, uint256 priceBefore, uint256 priceAfter, uint256 timestamp)"),
  answer: parseAbiItem("event AnswerUpdated(int256 indexed current, uint256 indexed roundId, uint256 updatedAt)"),
};

async function logs(address: Address, events: readonly any[], from: bigint, to: bigint) {
  const out: Log[] = [];
  for (let a = from; a <= to; a += RANGE) {
    const b = a + RANGE - 1n > to ? to : a + RANGE - 1n;
    const part = await client.getLogs({ address, events, fromBlock: a, toBlock: b } as any);
    out.push(...(part as Log[]));
  }
  return out;
}

const ser = (v: any): any =>
  typeof v === "bigint" ? v.toString() : Array.isArray(v) ? v.map(ser) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ser(x)])) : v;
const slim = (l: any) => ({ block: Number(l.blockNumber), idx: l.logIndex, tx: l.transactionHash, ev: l.eventName, args: ser(l.args) });

async function main() {
  const head = BigInt(process.env.VALUE_TO_BLOCK || "66803448") // pinned snapshot: other agents keep sending loops, so the page and docs describe one fixed block;
  const from = BigInt(dep.deployBlock);
  const aggregator = (await client.readContract({ address: CL_PROXY, abi: proxyAbi, functionName: "aggregator" })) as Address;
  const desc = await client.readContract({ address: CL_PROXY, abi: proxyAbi, functionName: "description" });
  const dec = await client.readContract({ address: CL_PROXY, abi: proxyAbi, functionName: "decimals" });
  const latest = (await client.readContract({ address: CL_PROXY, abi: proxyAbi, functionName: "latestRoundData", blockNumber: head })) as any;
  console.log("head", head, "from", from, "aggregator", aggregator, desc, dec, "latest answer", latest[1], "updatedAt", latest[3]);

  const vaultEvs = [E.rebalanced, E.skipped, E.holdings, E.deposit, E.withdraw, E.policy];
  const [vault, keeper, pair, skewer, answers] = await Promise.all([
    logs(dep.vault, vaultEvs, from, head),
    logs(dep.keeperVault, vaultEvs, from, head),
    logs(dep.pair, [E.sync], from, head),
    logs(dep.skewer, [E.skewed], from, head),
    logs(aggregator, [E.answer], from, head),
  ]);
  console.log({ vault: vault.length, keeper: keeper.length, sync: pair.length, skew: skewer.length, answers: answers.length });

  // Timestamps for every block we will plot (vault, keeper, skewer, pair, plus the oracle's own updatedAt).
  const blocks = [...new Set([...vault, ...keeper, ...pair, ...skewer].map((l) => Number(l.blockNumber)).concat([Number(from), Number(head)]))];
  const ts: Record<number, number> = {};
  let i = 0;
  const workers = Array.from({ length: 8 }, async () => {
    while (i < blocks.length) {
      const n = blocks[i++];
      const b = await client.getBlock({ blockNumber: BigInt(n) });
      ts[n] = Number(b.timestamp);
    }
  });
  await Promise.all(workers);

  // Head state: vault and keeper-vault token balances, pair reserves, native reserve.
  const erc20 = [parseAbiItem("function balanceOf(address) view returns (uint256)")] as const;
  const pairAbi = [parseAbiItem("function getReserves() view returns (uint112,uint112,uint32)")] as const;
  const bal = (t: Address, who: Address) => client.readContract({ address: t, abi: erc20, functionName: "balanceOf", args: [who], blockNumber: head });
  const [vKUSD, vKETH, kKUSD, kKETH, res, vNative, kNative] = await Promise.all([
    bal(dep.kUSD, dep.vault), bal(dep.kETH, dep.vault), bal(dep.kUSD, dep.keeperVault), bal(dep.kETH, dep.keeperVault),
    client.readContract({ address: dep.pair, abi: pairAbi, functionName: "getReserves", blockNumber: head }) as Promise<any>,
    client.getBalance({ address: dep.vault, blockNumber: head }), client.getBalance({ address: dep.keeperVault, blockNumber: head }),
  ]);
  const headState = { vaultKUSD: vKUSD.toString(), vaultKETH: vKETH.toString(), keeperKUSD: kKUSD.toString(), keeperKETH: kKETH.toString(), reserve0: res[0].toString(), reserve1: res[1].toString(), vaultNative: vNative.toString(), keeperNative: kNative.toString() };
  console.log(headState);

  const out = {
    headState,
    generatedAt: new Date().toISOString(),
    rpc: RPC.replace(/\/\/([^/@]*@)?/, "//"),
    head: Number(head),
    from: Number(from),
    deployments: dep,
    chainlink: { proxy: CL_PROXY, aggregator, description: desc, decimals: dec, latest: { answer: latest[1].toString(), updatedAt: Number(latest[3]) } },
    vault: vault.map(slim),
    keeper: keeper.map(slim),
    sync: pair.map(slim),
    skewed: skewer.map(slim),
    answers: answers.map((l: any) => ({ block: Number(l.blockNumber), p: l.args.current.toString(), t: Number(l.args.updatedAt) })),
    blockTs: ts,
  };
  writeFileSync(resolve(ROOT, "docs/data/value-raw.json"), JSON.stringify(out));
  console.log("wrote docs/data/value-raw.json");
}
main().catch((e) => { console.error(e); process.exit(1); });
