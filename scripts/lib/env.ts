import { config } from "dotenv";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  http,
  type Hex,
  type Address,
  type PublicClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia, lasna } from "../../web/shared/chains.js";
import type { Clients, Deployments } from "../../web/shared/loops.js";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
config({ path: resolve(ROOT, ".env"), quiet: true });
config({ path: resolve(ROOT, ".secrets/deployer.env"), quiet: true });
config({ path: resolve(ROOT, ".secrets/keeper.env"), quiet: true });

export const env = {
  baseRpc: process.env.BASE_SEPOLIA_RPC || "https://sepolia.base.org",
  baseLogsRpc: process.env.BASE_SEPOLIA_LOGS_RPC || "https://base-sepolia-rpc.publicnode.com",
  baseLogsMaxRange: BigInt(process.env.BASE_SEPOLIA_LOGS_MAX_RANGE || "4000"),
  baseWs: process.env.BASE_SEPOLIA_WS || "wss://base-sepolia-rpc.publicnode.com",
  lasnaRpc: process.env.LASNA_RPC || "https://lasna-rpc.rnk.dev/",
  relayer: (process.env.RELAYER_ADDRESS || "") as Address | "",
  keeper: (process.env.KEEPER_ADDRESS || "") as Address | "",
};

export function deployerAccount() {
  const pk = process.env.DEPLOYER_PRIVATE_KEY as Hex | undefined;
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) {
    throw new Error("DEPLOYER_PRIVATE_KEY missing (env or .secrets/deployer.env)");
  }
  return privateKeyToAccount(pk);
}

export function clients() {
  const account = deployerAccount();
  const base = createPublicClient({ chain: baseSepolia, transport: http(env.baseRpc, { retryCount: 4 }) });
  const baseLogs = createPublicClient({ chain: baseSepolia, transport: http(env.baseLogsRpc, { retryCount: 4 }) });
  const lasnaC = createPublicClient({ chain: lasna, transport: http(env.lasnaRpc, { retryCount: 4 }) });
  const baseW = createWalletClient({ account, chain: baseSepolia, transport: http(env.baseRpc, { retryCount: 2 }) });
  const lasnaW = createWalletClient({ account, chain: lasna, transport: http(env.lasnaRpc, { retryCount: 2 }) });
  const loopClients: Clients = {
    base: base as PublicClient,
    baseLogs: baseLogs as PublicClient,
    baseLogsMaxRange: env.baseLogsMaxRange,
    lasna: lasnaC as PublicClient,
  };
  return { account, base, baseLogs, lasna: lasnaC, baseW, lasnaW, loopClients };
}

/** Reads a forge artifact from contracts/out. */
export function artifact(file: string, name: string): { abi: any[]; bytecode: Hex } {
  const p = resolve(ROOT, "contracts/out", file, `${name}.json`);
  if (!existsSync(p)) throw new Error(`artifact ${p} missing: run 'forge build' in contracts/`);
  const j = JSON.parse(readFileSync(p, "utf8"));
  return { abi: j.abi, bytecode: j.bytecode.object as Hex };
}

export const STATE_PATH = resolve(ROOT, process.env.KAIROS_STATE || "deployments/state.json");

export type State = Partial<{
  kETH: Address;
  kUSD: Address;
  factory: Address;
  pair: Address;
  ethIsToken0: boolean;
  seeded: boolean;
  lasnaNonce: number;
  reactivePredicted: Address;
  vault: Address;
  deposited: boolean;
  vaultFunded: boolean;
  skewer: Address;
  minterGranted: boolean;
  reactive: Address;
  relayerFunded: boolean;
  faucet: Address;
  faucetMinter: boolean;
  keeperVault: Address;
  keeperDeposited: boolean;
  keeperFunded: boolean;
  previous: { vault: Address; reactive: Address; lasnaDeployBlock?: number; baseDeployBlock?: number };
  baseDeployBlock: number;
  lasnaDeployBlock: number;
  gasSpent: { base: string; lasna: string };
}>;

export function loadState(): State {
  return existsSync(STATE_PATH) ? JSON.parse(readFileSync(STATE_PATH, "utf8")) : {};
}

export function saveState(s: State) {
  mkdirSync(dirname(STATE_PATH), { recursive: true });
  writeFileSync(STATE_PATH, JSON.stringify(s, null, 2) + "\n");
}

export function loadDeployments(): Deployments {
  const p = resolve(ROOT, "web/src/deployments.json");
  if (!existsSync(p)) throw new Error("web/src/deployments.json missing: run npm run deploy first");
  const d = JSON.parse(readFileSync(p, "utf8"));
  if (!d.baseSepolia?.vault) throw new Error("deployments.json has no vault yet: run npm run deploy");
  return d;
}

export function writeJson(rel: string, data: unknown) {
  const p = resolve(ROOT, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(data, null, 2) + "\n");
}

/**
 * Lasna's eth_maxPriorityFeePerGas returns 0 but the node rejects a tip below 1 wei, and viem's fee estimation
 * passes that 0 through. Every Lasna write spreads these explicit fees (base fee is 100 gwei).
 */
export const LASNA_FEES = { maxPriorityFeePerGas: 1_000_000_000n, maxFeePerGas: 250_000_000_000n } as const;

/** Throwaway keeper key for the keeper-bot baseline (.secrets/keeper.env, gitignored). */
export function keeperAccount() {
  const pk = process.env.KEEPER_PRIVATE_KEY as Hex | undefined;
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) throw new Error("KEEPER_PRIVATE_KEY missing (.secrets/keeper.env)");
  return privateKeyToAccount(pk);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
