#!/usr/bin/env bash
# Polls the deployer's Base Sepolia balance every 15 s; exits 0 once it is >= MIN (default 0.2 ETH).
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -f .secrets/deployer.env ]] && source .secrets/deployer.env
: "${DEPLOYER_ADDRESS:=$(cast wallet address --private-key "$DEPLOYER_PRIVATE_KEY")}"
RPC="${BASE_SEPOLIA_RPC:-https://sepolia.base.org}"
MIN="${MIN:-0.2}"
min_wei=$(cast to-wei "$MIN")
echo "waiting for >= $MIN ETH on $DEPLOYER_ADDRESS (Base Sepolia)"
while :; do
  bal=$(cast balance "$DEPLOYER_ADDRESS" --rpc-url "$RPC" 2>/dev/null || echo 0)
  if [[ $(echo "$bal >= $min_wei" | bc) -eq 1 ]]; then echo "funded: $(cast from-wei "$bal") ETH"; exit 0; fi
  echo "$(date -u +%H:%M:%S) balance $(cast from-wei "$bal") ETH"
  sleep 15
done
