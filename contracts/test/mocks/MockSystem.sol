// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {ISystemContract} from "reactive-lib/interfaces/ISystemContract.sol";

/// @notice Test double for the Reactive system contract. Etched at 0x8888…8888.
///         Records subscribe() and requestCallbackV_1_0() calls and implements debt accounting.
contract MockSystem {
    struct Sub {
        address subscriber;
        uint256 chainId;
        address contractAddr;
        uint256 topic0;
        uint256 topic1;
        uint256 topic2;
        uint256 topic3;
    }

    struct Cb {
        address requester;
        uint256 chainId;
        address recipient;
        uint64 gasLimit;
        bytes payload;
    }

    Sub[] internal _subs;
    Cb[] internal _cbs;
    mapping(address => uint256) public debt;

    function subscribe(uint256 c, address a, uint256 t0, uint256 t1, uint256 t2, uint256 t3) external {
        _subs.push(Sub(msg.sender, c, a, t0, t1, t2, t3));
    }

    function unsubscribe(uint256, address, uint256, uint256, uint256, uint256) external {}

    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 memory config_) external {
        _cbs.push(Cb(msg.sender, config_.chainId, config_.recipient, config_.gasLimit, config_.payload));
    }

    function setDebt(address who, uint256 amount) external {
        debt[who] = amount;
    }

    receive() external payable {
        uint256 d = debt[msg.sender];
        debt[msg.sender] = msg.value >= d ? 0 : d - msg.value;
    }

    function subCount() external view returns (uint256) {
        return _subs.length;
    }

    function sub(uint256 i) external view returns (Sub memory) {
        return _subs[i];
    }

    function cbCount() external view returns (uint256) {
        return _cbs.length;
    }

    function cb(uint256 i) external view returns (Cb memory) {
        return _cbs[i];
    }
}
