// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {AbstractCallback} from "reactive-lib/base/AbstractCallback.sol";
import {IPayable} from "reactive-lib/interfaces/IPayable.sol";

import {IKairosVault} from "../interfaces/IKairosVault.sol";
import {MainnetRebalancingVault} from "./MainnetRebalancingVault.sol";

/// @title KairosVault
/// @notice A two-token vault on Base Sepolia that snaps back to its target weight the second the market pushes it out
///         of band. It does not watch anything itself: KairosReactive on Reactive Lasna watches the pair, decides,
///         and calls `rebalance()` through the Reactive callback proxy. Every executed rebalance is a real swap on
///         the Uniswap V2 pair. Anyone can deposit and withdraw (see RebalancingVault).
/// @dev The only trigger is the Reactive Network: no keeper, no owner call.
contract KairosVaultMainnet is MainnetRebalancingVault, IKairosVault, AbstractCallback {
    /// @notice Audit trail: what the reactive contract saw when it decided (never used for execution).
    event CallbackReceived(bytes32 indexed originTx, uint256 originBlock, uint112 r0Seen, uint112 r1Seen);

    /// @param callbackProxy_ Reactive callback proxy on this chain (Base Sepolia: 0x476F…3585).
    /// @param callbackSender_ KairosReactive's address on Lasna (precomputed from the deployer's Lasna nonce).
    /// @param pair_ Uniswap V2 pair holding the vault's two tokens.
    /// @param policy_ Initial policy (bounds-checked).
    constructor(address callbackProxy_, address callbackSender_, address pair_, Policy memory policy_)
        payable
        MainnetRebalancingVault("Kairos Mainnet Vault Share", "kMVS", pair_, policy_)
        AbstractCallback(IPayable(payable(callbackProxy_)), callbackSender_)
    {
        if (callbackProxy_ == address(0) || callbackSender_ == address(0)) revert ZeroAddress();
    }

    /// @inheritdoc IKairosVault
    /// @dev Two independent checks: msg.sender must be the callback proxy (onlyServiceProvider) AND the injected
    ///      first argument must be our KairosReactive (onlyCallbackSender).
    function rebalance(address reactiveSender, bytes32 originTx, uint256 originBlock, uint112 r0Seen, uint112 r1Seen)
        external
        override
        onlyServiceProvider
        onlyCallbackSender(reactiveSender)
    {
        emit CallbackReceived(originTx, originBlock, r0Seen, r1Seen);
        _rebalance(originTx, originBlock);
    }

    /// @notice Callback reserve health: native balance held here and outstanding debt at the callback proxy.
    function reserveHealth() external view returns (uint256 ethBalance, uint256 debt) {
        return (address(this).balance, _SERVICE_PROVIDER.debt(address(this)));
    }

    /// @notice Settles any outstanding callback-proxy debt from this contract's balance. Anyone may call.
    function coverDebt() external {
        _coverDebt();
    }

    /// @notice Withdraw native callback reserves (ETH for callback fees only; never depositors' tokens).
    function withdrawNative(address payable to, uint256 amount) external onlyOwner {
        _pay(to, amount);
    }
}
