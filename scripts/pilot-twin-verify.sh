#!/usr/bin/env bash
# Sourcify-verifies the Kairos Pilot fixed-policy twin. Reads deployments/pilot.json (twin) only.
set -uo pipefail
export PATH="$HOME/.foundry/bin:$PATH"
cd "$(dirname "$0")/../contracts"
S=../deployments/pilot.json
j() { python3 -c "import json;d=json.load(open('$S'));print(d['twin'].get('$1','') if '$1'!='aggregator' and '$1'!='feed' else d['$1'])"; }
ME=0xa71Ec4CE4E12b83D28E527e23F30cf13aD663910
PROXY=0x476F44b11F5C942c58f4c8E3d0300E5710743585
v() { echo "== $3 @ $2 (chain $1)"; forge verify-contract --verifier sourcify --chain "$1" "$2" "$3" ${4:+--constructor-args "$4"} --watch 2>&1 | tail -3; }
v 84532 "$(j tETH)" src/DemoToken.sol:DemoToken "$(cast abi-encode 'c(string,string,address)' 'Kairos Twin Demo ETH' tETH $ME)"
v 84532 "$(j tUSD)" src/DemoToken.sol:DemoToken "$(cast abi-encode 'c(string,string,address)' 'Kairos Twin Demo USD' tUSD $ME)"
v 84532 "$(j pool)" src/v3/OraclePool.sol:OraclePool "$(cast abi-encode 'c(address,address,address,uint256,uint256)' $(j tETH) $(j tUSD) $(j feed) 30 3600)"
v 84532 "$(j vault)" src/v3/KairosVaultV3.sol:KairosVaultV3 "$(cast abi-encode 'c(address,address,address,(uint16,uint16,uint16,uint16,uint32,uint32,uint16))' $PROXY $(j reactive) $(j pool) '(5000,50,50,2500,0,3600,200)')"
v 5318007 "$(j reactive)" src/v3/KairosReactiveV3.sol:KairosReactiveV3 "$(cast abi-encode 'c(uint256,address,address,uint8,(uint16,uint16,uint32,uint32,uint32,uint16,uint128),uint64,uint256,uint256,int256)' 84532 $(j aggregator) $(j vault) 8 '(5000,50,0,120,3600,200,1000000000000000000)' 600000 $(j initEth) $(j initUsd) $(j initAnswer))"
