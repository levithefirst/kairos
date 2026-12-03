#!/usr/bin/env bash
# Sourcify-verifies the mainnet mirror (no API key). Reads docs/data/mainnet-state.<chain>.json.
set -uo pipefail
cd "$(dirname "$0")/../contracts"
CHAIN=${1:-base}
S=../docs/data/mainnet-state.$CHAIN.json
j() { python3 -c "import json;print(json.load(open('$S')).get('$1',''))"; }
case $CHAIN in
  base) ID=8453; BAND=2; PROXY=0xCc780DdE33f56f55dE778D42c930959374a4a068; PAIR=0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C;;
  arbitrum) ID=42161; BAND=8; PROXY=0xaee8d2deBaB5bE353bfec167C58a549923892e11; PAIR=0xF64Dfe17C8b87F012FCf50FbDA1D62bfA148366a;;
esac
FORGE=${FORGE:-$HOME/.foundry/bin/forge}; CAST=${CAST:-$HOME/.foundry/bin/cast}
echo "== vault $(j vault) ($ID)"
$FORGE verify-contract --verifier sourcify --chain $ID "$(j vault)" src/mainnet/KairosVaultMainnet.sol:KairosVaultMainnet \
  --constructor-args "$($CAST abi-encode 'c(address,address,address,(uint16,uint16,uint16,uint16,uint32))' $PROXY $(j reactive) $PAIR "(5000,$BAND,50,5000,30)")" --watch 2>&1 | tail -3
echo "== reactive $(j reactive) (1597)"
$FORGE verify-contract --verifier sourcify --chain 1597 "$(j reactive)" src/mainnet/KairosReactiveMainnet.sol:KairosReactiveMainnet --watch 2>&1 | tail -3
