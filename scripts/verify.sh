#!/usr/bin/env bash
# Sourcify-verifies every deployed contract (no API key). Reads deployments/state.json.
set -uo pipefail
cd "$(dirname "$0")/../contracts"
S=../deployments/state.json
j() { python3 -c "import json;print(json.load(open('$S')).get('$1',''))"; }
ME=$(python3 -c "import json;print(json.load(open('../web/src/deployments.json'))['deployer'])")
PROXY=0x476F44b11F5C942c58f4c8E3d0300E5710743585
v() { # chain address contract args
  echo "== $3 @ $2 (chain $1)"
  forge verify-contract --verifier sourcify --chain "$1" "$2" "$3" ${4:+--constructor-args "$4"} --watch 2>&1 | tail -3
}
v 84532 "$(j kETH)" src/DemoToken.sol:DemoToken "$(cast abi-encode 'c(string,string,address)' 'Kairos Demo ETH' kETH $ME)"
v 84532 "$(j kUSD)" src/DemoToken.sol:DemoToken "$(cast abi-encode 'c(string,string,address)' 'Kairos Demo USD' kUSD $ME)"
v 84532 "$(j vault)" src/KairosVault.sol:KairosVault "$(cast abi-encode 'c(address,address,address,(uint16,uint16,uint16,uint16,uint32))' $PROXY $(j reactive) $(j pair) '(5000,150,100,2500,3)')"
v 84532 "$(j skewer)" src/KairosSkewer.sol:KairosSkewer "$(cast abi-encode 'c(address,address,address,uint256,uint256)' $(j pair) $(j kETH) $(j kUSD) 800 10)"
v 84532 "$(j factory)" lib/v2-core/contracts/UniswapV2Factory.sol:UniswapV2Factory "$(cast abi-encode 'c(address)' $ME)"
v 84532 "$(j pair)" lib/v2-core/contracts/UniswapV2Pair.sol:UniswapV2Pair
KEEPER=$(python3 -c "import json;print(json.load(open('../web/src/deployments.json')).get('keeper',''))")
[ -n "$(j faucet)" ] && v 84532 "$(j faucet)" src/KairosFaucet.sol:KairosFaucet "$(cast abi-encode 'c(address,address)' $(j kETH) $(j kUSD))"
[ -n "$(j keeperVault)" ] && v 84532 "$(j keeperVault)" src/KeeperVault.sol:KeeperVault "$(cast abi-encode 'c(address,(uint16,uint16,uint16,uint16,uint32),address)' $(j pair) '(5000,150,100,2500,3)' $KEEPER)"
echo "KairosReactive: constructor args are read from the creation tx by Sourcify"
v 5318007 "$(j reactive)" src/KairosReactive.sol:KairosReactive
