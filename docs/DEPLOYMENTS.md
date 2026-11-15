# Deployments

**Status: waiting for testnet funds** (docs/HANDOFF.md §1). The deploy has been rehearsed end to end on anvil forks
of Base Sepolia and Lasna (real system contract, real callback proxy): ~0.03 ETH including 0.02 ETH of callback
reserves, and ~2.15 lREACT including the reactive contract's 2 lREACT reserve.

This file is completed after `npm run deploy` with: every address on both chains, explorer + Sourcify links,
deploy block numbers, the precomputed-vs-actual reactive address check, and actual spend.

| Contract | Chain | Address | Explorer | Sourcify |
|---|---|---|---|---|
| KairosVault | Base Sepolia | _pending_ | | |
| KairosReactive | Lasna | _pending_ | | |
| KairosSkewer | Base Sepolia | _pending_ | | |
| UniswapV2Pair (kETH/kUSD) | Base Sepolia | _pending_ | | |
| UniswapV2Factory | Base Sepolia | _pending_ | | |
| kETH / kUSD | Base Sepolia | _pending_ | | |

Fixed infrastructure: Base Sepolia callback proxy `0x476F44b11F5C942c58f4c8E3d0300E5710743585`, Lasna system
contract `0x8888888888888888888888888888888888888888`, deployer `0xa71Ec4CE4E12b83D28E527e23F30cf13aD663910`,
guest relayer `0x3E758dA840452805B6bD3A6fD1048E7BFeD2E34b`.
