// SPDX-License-Identifier: GPL-3.0
// Import shim only. Not a Kairos contract.
// Pulls the UNMODIFIED canonical Uniswap v2-core factory (and, transitively, the pair) into the build at
// its own 0.5.16 pragma, so tests and deploy scripts can use the real artifacts via deployCode / out/.
pragma solidity =0.5.16;

import "v2-core/contracts/UniswapV2Factory.sol";
