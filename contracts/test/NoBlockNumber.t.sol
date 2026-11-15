// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Test, Vm} from "forge-std/Test.sol";

/// @notice Standing rule: timers use block.timestamp, never block counts. Fails if `block.number` appears
///         anywhere in the Kairos sources (src/, excluding the v2-core import shim).
contract NoBlockNumberTest is Test {
    function test_noBlockNumberInSrc() public view {
        Vm.DirEntry[] memory entries = vm.readDir("./src", 3);
        uint256 checked;
        for (uint256 i = 0; i < entries.length; i++) {
            if (entries[i].isDir) continue;
            string memory path = entries[i].path;
            if (!_endsWith(path, ".sol") || _contains(path, "/v2/")) continue;
            string memory src = vm.readFile(path);
            assertFalse(_contains(src, "block.number"), path);
            checked++;
        }
        assertGe(checked, 6, "scanned the Kairos sources");
    }

    function _contains(string memory h, string memory n) internal pure returns (bool) {
        bytes memory hb = bytes(h);
        bytes memory nb = bytes(n);
        if (nb.length > hb.length) return false;
        for (uint256 i = 0; i <= hb.length - nb.length; i++) {
            bool ok = true;
            for (uint256 j = 0; j < nb.length; j++) {
                if (hb[i + j] != nb[j]) {
                    ok = false;
                    break;
                }
            }
            if (ok) return true;
        }
        return false;
    }

    function _endsWith(string memory s, string memory suf) internal pure returns (bool) {
        bytes memory a = bytes(s);
        bytes memory b = bytes(suf);
        if (b.length > a.length) return false;
        for (uint256 i = 0; i < b.length; i++) if (a[a.length - b.length + i] != b[i]) return false;
        return true;
    }
}
