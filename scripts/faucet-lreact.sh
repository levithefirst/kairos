#!/usr/bin/env bash
# Sends Base Sepolia ETH to the official lREACT faucet (1 ETH -> 100 lREACT, credited on Lasna to the same
# address) and waits for the lREACT to arrive. Usage: scripts/faucet-lreact.sh [amount-eth, default 0.05]
# Guard: refuses > 0.5 ETH per call (the faucet silently burns anything above 5 ETH per tx).
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -f .secrets/deployer.env ]] && source .secrets/deployer.env
FAUCET=0x2afaFD298b23b62760711756088F75B7409f5967
BASE_RPC="${BASE_SEPOLIA_RPC:-https://sepolia.base.org}"
LASNA="${LASNA_RPC:-https://lasna-rpc.rnk.dev/}"
AMOUNT="${1:-0.05}"
if [[ $(echo "$AMOUNT > 0.5" | bc) -eq 1 ]]; then echo "refusing: $AMOUNT ETH > 0.5 cap"; exit 1; fi
ADDR=$(cast wallet address --private-key "$DEPLOYER_PRIVATE_KEY")
before=$(cast balance "$ADDR" --rpc-url "$LASNA")
echo "lREACT before: $(cast from-wei "$before")"
cast send "$FAUCET" "request(address)" "$ADDR" --value "${AMOUNT}ether" --rpc-url "$BASE_RPC" --private-key "$DEPLOYER_PRIVATE_KEY" | grep -E "transactionHash|status"
for i in $(seq 1 80); do
  now=$(cast balance "$ADDR" --rpc-url "$LASNA")
  if [[ $(echo "$now > $before" | bc) -eq 1 ]]; then echo "lREACT now: $(cast from-wei "$now")"; exit 0; fi
  sleep 5
done
echo "lREACT not yet credited after ~400 s; check https://lasna.reactscan.net/address/$ADDR"; exit 1
