// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {KairosVaultV3} from "../v3/KairosVaultV3.sol";

/// @title PilotVault
/// @notice Kairos v3 vault whose target and band are set by the PolicyRegistry (the AI policy loop), and whose
///         rebalance is triggered by the registry inside the same Reactive callback that activates a policy.
contract PilotVault is KairosVaultV3 {
    address public registry;

    error NotRegistry();
    error RegistrySet();

    event RegistrySetTo(address registry);

    constructor(address callbackProxy_, address callbackSender_, address venue_, Policy memory policy_)
        payable
        KairosVaultV3(callbackProxy_, callbackSender_, venue_, policy_)
    {}

    modifier onlyRegistry() {
        if (msg.sender != registry) revert NotRegistry();
        _;
    }

    /// @notice One-time wiring (the registry needs the vault address at construction).
    function setRegistry(address registry_) external onlyOwner {
        if (registry != address(0)) revert RegistrySet();
        require(registry_ != address(0), "zero");
        registry = registry_;
        emit RegistrySetTo(registry_);
    }

    /// @notice Applies an activated (bounded, non-vetoed) policy. Vault bounds still apply.
    function applyPilotPolicy(uint16 targetWeightBps, uint16 bandBps) external onlyRegistry {
        Policy memory p = policy;
        p.targetWeightBps = targetWeightBps;
        p.bandBps = bandBps;
        _setPolicy(p);
    }

    function pilotRebalance(bytes32 originTx, uint256 originBlock, int256 answerSeen) external onlyRegistry {
        _rebalance(originTx, originBlock, answerSeen);
    }
}
