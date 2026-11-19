import { defineChain, getAddress } from "viem";
import { baseSepolia } from "viem/chains";

export const BASE_SEPOLIA_ID = 84532;
export const LASNA_ID = 5318007;
export const CALLBACK_PROXY = "0x476F44b11F5C942c58f4c8E3d0300E5710743585" as const;
export const SYSTEM_CONTRACT = "0x8888888888888888888888888888888888888888" as const;

export const lasna = defineChain({
  id: LASNA_ID,
  name: "Reactive Lasna",
  nativeCurrency: { name: "lREACT", symbol: "lREACT", decimals: 18 },
  rpcUrls: { default: { http: ["https://lasna-rpc.rnk.dev/"] } },
  blockExplorers: { default: { name: "Reactscan", url: "https://lasna.reactscan.net" } },
});

export { baseSepolia };

export const explorer = {
  baseTx: (h: string) => `https://sepolia.basescan.org/tx/${h}`,
  baseAddr: (a: string) => `https://sepolia.basescan.org/address/${a}`,
  baseWrite: (a: string) => `https://sepolia.basescan.org/address/${a}#writeContract`,
  lasnaTx: (h: string) => `https://lasna.reactscan.net/tx/${h}`,
  lasnaAddr: (a: string) => `https://lasna.reactscan.net/address/${a}`,
  // repo.sourcify.dev only resolves EIP-55 checksummed addresses; a lowercase one shows "not found".
  sourcify: (chainId: number, a: string) => `https://repo.sourcify.dev/${chainId}/${getAddress(a)}`,
};

/** Base Sepolia produces a block roughly every 200 ms. */
export const BASE_BLOCK_MS = 200;
