#!/usr/bin/env bash
# Sourcify-verifies every Kairos v3 contract (no API key). Reads deployments/v3.json only.
set -uo pipefail
cd "$(dirname "$0")/../contracts"
S=../deployments/v3.json
j() { python3 -c "import json;print(json.load(open('$S')).get('$1',''))"; }
ME=0xa71Ec4CE4E12b83D28E527e23F30cf13aD663910
PROXY=0x476F44b11F5C942c58f4c8E3d0300E5710743585
v() { # chain address contract [args]
  echo "== $3 @ $2 (chain $1)"
  forge verify-contract --verifier sourcify --chain "$1" "$2" "$3" ${4:+--constructor-args "$4"} --watch 2>&1 | tail -3
}
v 84532 "$(j k3ETH)" src/DemoToken.sol:DemoToken "$(cast abi-encode 'c(string,string,address)' 'Kairos v3 Demo ETH' k3ETH $ME)"
v 84532 "$(j k3USD)" src/DemoToken.sol:DemoToken "$(cast abi-encode 'c(string,string,address)' 'Kairos v3 Demo USD' k3USD $ME)"
v 84532 "$(j pool)" src/v3/OraclePool.sol:OraclePool "$(cast abi-encode 'c(address,address,address,uint256,uint256)' $(j k3ETH) $(j k3USD) $(j feed) 30 3600)"
v 84532 "$(j vault)" src/v3/KairosVaultV3.sol:KairosVaultV3 "$(cast abi-encode 'c(address,address,address,(uint16,uint16,uint16,uint16,uint32,uint32,uint16))' $PROXY $(j reactive) $(j pool) '(5000,5,50,2500,10,3600,200)')"
v 5318007 "$(j reactive)" src/v3/KairosReactiveV3.sol:KairosReactiveV3
