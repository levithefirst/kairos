/** Shared v3 config + clients. The deployer key is read from a file into memory, never printed. */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "dotenv";
import { createPublicClient, createWalletClient, http, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia, lasna } from "../../web/shared/chains.js";
import { env, ROOT, writeJson } from "./env.js";

/** Chainlink ETH/USD on Base Sepolia (the proxy; the aggregator behind it is read with aggregator()). */
export const CHAINLINK_ETH_USD_PROXY = "0x4aDC67696bA383F43DD60A9e78F2C97Fbbfc7cb1" as Address;

/** Vault policy. Band 5 bps of weight ≈ 0.2% of ETH price, so most Chainlink testnet updates cross it. */
export const V3_POLICY = {
  targetWeightBps: 5000,
  bandBps: 5,
  maxSlippageBps: 50,
  maxTradeBps: 2500,
  cooldownSec: 10,
  maxPriceAgeSec: 3600,
  maxDeviationBps: 200,
} as const;

export const V3_REACTIVE_POLICY = {
  targetWeightBps: 5000,
  bandBps: 5,
  cooldownSec: 0,
  pendingTimeoutSec: 120,
  maxPriceAgeSec: 3600,
  maxDeviationBps: 200,
  minTradeValue: 1_000_000_000_000_000_000n, // 1 k3USD
} as const;

export const V3_GAS_LIMIT = 600_000n;

export const V3_STATE = resolve(ROOT, "deployments/v3.json");
export const DEPLOYER_ENV = process.env.KAIROS_DEPLOYER_ENV || "/home/box/.secrets/kairos/deployer.env";

export type V3State = Partial<{
  feed: Address;
  aggregator: Address;
  k3ETH: Address;
  k3USD: Address;
  pool: Address;
  poolSeeded: boolean;
  lasnaNonce: number;
  reactivePredicted: Address;
  vault: Address;
  deposited: boolean;
  vaultFunded: boolean;
  reactive: Address;
  initEth: string;
  initUsd: string;
  initAnswer: string;
  baseDeployBlock: number;
  lasnaDeployBlock: number;
  txs: Record<string, Hex>;
  verified: Record<string, string>;
}>;

export function loadV3(): V3State {
  return existsSync(V3_STATE) ? JSON.parse(readFileSync(V3_STATE, "utf8")) : {};
}

export function saveV3(s: V3State) {
  writeJson("deployments/v3.json", s);
}

function v3Account() {
  if (!existsSync(DEPLOYER_ENV)) throw new Error(`deployer env file not found at ${DEPLOYER_ENV} (set KAIROS_DEPLOYER_ENV)`);
  const pk = parse(readFileSync(DEPLOYER_ENV)).DEPLOYER_PRIVATE_KEY as Hex | undefined;
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) throw new Error(`DEPLOYER_PRIVATE_KEY missing or malformed in ${DEPLOYER_ENV}`);
  return privateKeyToAccount(pk);
}

export function v3Reader() {
  const base = createPublicClient({ chain: baseSepolia, transport: http(env.baseRpc, { retryCount: 4 }) });
  const baseLogs = createPublicClient({ chain: baseSepolia, transport: http(env.baseLogsRpc, { retryCount: 4 }) });
  const lasnaC = createPublicClient({ chain: lasna, transport: http(env.lasnaRpc, { retryCount: 4 }) });
  return { base, baseLogs, lasna: lasnaC };
}

export function v3Clients() {
  const account = v3Account();
  const r = v3Reader();
  const baseW = createWalletClient({ account, chain: baseSepolia, transport: http(env.baseRpc, { retryCount: 2 }) });
  const lasnaW = createWalletClient({ account, chain: lasna, transport: http(env.lasnaRpc, { retryCount: 2 }) });
  return { account, ...r, baseW, lasnaW };
}
