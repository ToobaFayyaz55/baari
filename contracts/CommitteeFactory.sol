// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Committee} from "./Committee.sol";

/// @title Committee factory
/// @notice Creates committees and remembers which addresses were invited to which one.
/// @dev Every committee is its own contract, so a problem in one group cannot touch another group's money.
/// The factory has no owner and no power over the committees it creates.
contract CommitteeFactory {
    /// @notice The only token committees use. Fixing it here keeps harmful tokens out.
    IERC20 public immutable token;

    mapping(address member => address[] committees) private _committeesOf;
    mapping(address committee => bool created) public isCommittee;

    event CommitteeCreated(address indexed committee, address indexed creator, string name);

    constructor(IERC20 token_) {
        token = token_;
    }

    function create(Committee.Terms calldata terms, address[] calldata invited) external returns (address committee) {
        committee = address(new Committee(token, terms, invited));
        isCommittee[committee] = true;
        for (uint256 i = 0; i < invited.length; i++) {
            _committeesOf[invited[i]].push(committee);
        }
        emit CommitteeCreated(committee, msg.sender, terms.name);
    }

    function committeeCount(address member) external view returns (uint256) {
        return _committeesOf[member].length;
    }

    /// @notice A page of a member's committees, newest first.
    /// @dev Paged because anyone can invite any address, so the list can grow without limit.
    function committeesOf(address member, uint256 skip, uint256 limit) external view returns (address[] memory page) {
        address[] storage all = _committeesOf[member];
        uint256 left = skip < all.length ? all.length - skip : 0;
        page = new address[](left < limit ? left : limit);
        for (uint256 i = 0; i < page.length; i++) {
            page[i] = all[left - 1 - i];
        }
    }
}
