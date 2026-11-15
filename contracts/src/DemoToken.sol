// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title DemoToken
/// @notice TESTNET ONLY. A plain 18-decimal ERC-20 used for the Kairos demo pool (kETH / kUSD).
///         It has no value. Accounts holding MINTER_ROLE (the deployer and KairosSkewer) can mint.
contract DemoToken is ERC20, AccessControl {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    /// @param name_ Token name, e.g. "Kairos Demo ETH".
    /// @param symbol_ Token symbol, e.g. "kETH".
    /// @param admin_ Receives DEFAULT_ADMIN_ROLE and MINTER_ROLE.
    constructor(string memory name_, string memory symbol_, address admin_) ERC20(name_, symbol_) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin_);
        _grantRole(MINTER_ROLE, admin_);
    }

    /// @notice Mints demo tokens. Testnet only.
    function mint(address to, uint256 amount) external onlyRole(MINTER_ROLE) {
        _mint(to, amount);
    }
}
