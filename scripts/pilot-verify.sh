#!/usr/bin/env bash
# Sourcify-verifies every Kairos Pilot contract (no API key). Reads deployments/pilot.json only.
set -uo pipefail
export PATH="$HOME/.foundry/bin:$PATH"
cd "$(dirname "$0")/../contracts"
S=../deployments/pilot.json
j() { python3 -c "import json;print(json.load(open('$S')).get('$1',''))"; }
ME=0xa71Ec4CE4E12b83D28E527e23F30cf13aD663910
PROXY=0x476F44b11F5C942c58f4c8E3d0300E5710743585
v() { echo "== $3 @ $2 (chain $1)"; forge verify-contract --verifier sourcify --chain "$1" "$2" "$3" ${4:+--constructor-args "$4"} --watch 2>&1 | tail -3; }
v 84532 "$(j pETH)" src/DemoToken.sol:DemoToken "$(cast abi-encode 'c(string,string,address)' 'Kairos Pilot Demo ETH' pETH $ME)"
v 84532 "$(j pUSD)" src/DemoToken.sol:DemoToken "$(cast abi-encode 'c(string,string,address)' 'Kairos Pilot Demo USD' pUSD $ME)"
v 84532 "$(j pool)" src/v3/OraclePool.sol:OraclePool "$(cast abi-encode 'c(address,address,address,uint256,uint256)' $(j pETH) $(j pUSD) $(j feed) 30 3600)"
v 84532 "$(j vault)" src/pilot/PilotVault.sol:PilotVault "$(cast abi-encode 'c(address,address,address,(uint16,uint16,uint16,uint16,uint32,uint32,uint16))' $PROXY $(j reactive) $(j pool) '(5000,50,50,2500,0,3600,200)')"
v 84532 "$(j registry)" src/pilot/PolicyRegistry.sol:PolicyRegistry "$(cast abi-encode 'c(address,address,address,address,(uint16,uint16,uint16,uint16,uint16,uint16,uint16,uint32,uint32,uint32,uint32),uint16,uint16)' $PROXY $(j reactive) $(j vault) $(j agent) '(10,500,3000,7000,100,1000,5000,60,60,900,0)' 50 5000)"
v 5318007 "$(j reactive)" src/pilot/KairosPilotReactive.sol:KairosPilotReactive "$(cast abi-encode 'c(uint256,address,address,uint64,uint32,int256)' 84532 $(j aggregator) $(j registry) 1500000 3600 $(j initAnswer))"
