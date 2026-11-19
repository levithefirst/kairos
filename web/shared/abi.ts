import { parseAbi } from "viem";

export const vaultAbi = parseAbi([
  "function rebalance(address reactiveSender, bytes32 originTx, uint256 originBlock, uint112 r0Seen, uint112 r1Seen)",
  "function policy() view returns (uint16 targetWeightBps, uint16 bandBps, uint16 maxSlippageBps, uint16 maxTradeBps, uint32 cooldownSec)",
  "function lastRebalanceAt() view returns (uint256)",
  "function rebalanceCount() view returns (uint256)",
  "function paused() view returns (bool)",
  "function currentWeightBps() view returns (uint256)",
  "function reserveHealth() view returns (uint256 ethBalance, uint256 debt)",
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function deposit(uint256 max0, uint256 max1, uint256 minShares, address receiver) returns (uint256 shares, uint256 used0, uint256 used1)",
  "function withdraw(uint256 shares, uint256 min0, uint256 min1, address receiver) returns (uint256 out0, uint256 out1)",
  "function previewWithdraw(uint256 shares) view returns (uint256 out0, uint256 out1)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function setTargetAndBand(uint16 targetWeightBps, uint16 bandBps)",
  "function setPaused(bool paused)",
  "function withdrawNative(address to, uint256 amount)",
  "event PolicyUpdated((uint16 targetWeightBps, uint16 bandBps, uint16 maxSlippageBps, uint16 maxTradeBps, uint32 cooldownSec) policy)",
  "event Deposit(address indexed sender, address indexed receiver, uint256 amount0, uint256 amount1, uint256 shares)",
  "event Withdraw(address indexed owner, address indexed receiver, uint256 amount0, uint256 amount1, uint256 shares)",
  "function coverDebt()",
  "function _CALLBACK_SENDER() view returns (address)",
  "event CallbackReceived(bytes32 indexed originTx, uint256 originBlock, uint112 r0Seen, uint112 r1Seen)",
  "event RebalanceSkipped(bytes32 indexed originTx, string reason)",
  "event Rebalanced(bytes32 indexed originTx, uint256 originBlock, bool sold0, uint256 amountIn, uint256 amountOut, uint256 weightBeforeBps, uint256 weightAfterBps, uint256 timestamp)",
  "event Holdings(uint256 bal0, uint256 bal1)",
]);

export const reactiveAbi = parseAbi([
  "function policy() view returns (uint16 targetWeightBps, uint16 bandBps, uint32 cooldownSec, uint32 pendingTimeoutSec, uint128 minTradeValue)",
  "function bal0() view returns (uint256)",
  "function bal1() view returns (uint256)",
  "function pending() view returns (bool)",
  "function pendingSince() view returns (uint256)",
  "function paused() view returns (bool)",
  "function requestCount() view returns (uint256)",
  "function lastRequestAt() view returns (uint256)",
  "function reserveHealth() view returns (uint256 balance, uint256 debt)",
  "function coverDebt()",
  "function setPaused(bool paused)",
  "function withdrawNative(address to, uint256 amount)",
  "function setGates(uint32 cooldownSec, uint32 pendingTimeoutSec, uint128 minTradeValue)",
  "event PolicyMirrored(bytes32 indexed originTx, uint16 targetWeightBps, uint16 bandBps)",
  "function previewDecision(uint112 r0, uint112 r1) view returns (uint8 code, uint256 weightBps)",
  "event PolicyDecision(bytes32 indexed originTx, uint8 code, uint256 weightBps)",
  "event RebalanceRequested(bytes32 indexed originTx, uint256 originBlock, uint256 weightBps, uint256 lasnaTimestamp)",
  "event HoldingsMirrored(bytes32 indexed originTx, uint256 bal0, uint256 bal1)",
  "event PendingCleared(bytes32 indexed originTx)",
]);

export const skewerAbi = parseAbi([
  "function skew() returns (bool down, uint256 amountIn)",
  "function nextSkewAt() view returns (uint256)",
  "function secondsUntilNextSkew() view returns (uint256)",
  "function spotPriceWad() view returns (uint256)",
  "function anchorPriceWad() view returns (uint256)",
  "function skewCount() view returns (uint256)",
  "event Skewed(bool down, uint256 amountIn, uint256 priceBefore, uint256 priceAfter, uint256 timestamp)",
  "error TooEarly(uint256 nextSkewAt, uint256 nowTimestamp)",
]);

export const keeperVaultAbi = parseAbi([
  "function rebalance(uint256 observedBlock)",
  "function keeper() view returns (address)",
  "function currentWeightBps() view returns (uint256)",
  "function lastRebalanceAt() view returns (uint256)",
  "function rebalanceCount() view returns (uint256)",
  "function policy() view returns (uint16 targetWeightBps, uint16 bandBps, uint16 maxSlippageBps, uint16 maxTradeBps, uint32 cooldownSec)",
  "event RebalanceSkipped(bytes32 indexed originTx, string reason)",
  "event Rebalanced(bytes32 indexed originTx, uint256 originBlock, bool sold0, uint256 amountIn, uint256 amountOut, uint256 weightBeforeBps, uint256 weightAfterBps, uint256 timestamp)",
]);

export const faucetAbi = parseAbi([
  "function drip()",
  "function nextDripAt(address) view returns (uint256)",
  "event Dripped(address indexed to, uint256 ethAmount, uint256 usdAmount)",
]);

export const pairAbi = parseAbi([
  "function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)",
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function mint(address to) returns (uint256)",
  "function sync()",
  "event Sync(uint112 reserve0, uint112 reserve1)",
]);

export const factoryAbi = parseAbi([
  "function createPair(address tokenA, address tokenB) returns (address pair)",
  "function getPair(address tokenA, address tokenB) view returns (address pair)",
]);

export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function approve(address, uint256) returns (bool)",
  "function mint(address to, uint256 amount)",
  "function grantRole(bytes32 role, address account)",
  "function hasRole(bytes32 role, address account) view returns (bool)",
  "function MINTER_ROLE() view returns (bytes32)",
]);

/** Shared by the Base Sepolia callback proxy and the Lasna system contract. */
export const payableServiceAbi = parseAbi([
  "function debt(address) view returns (uint256)",
  "function reserves(address) view returns (uint256)",
  "function depositTo(address) payable",
]);

export const DECISION_LABEL: Record<number, string> = {
  0: "in band",
  1: "pending",
  2: "cooldown",
  3: "dust",
  4: "paused",
  9: "rebalance requested",
};
