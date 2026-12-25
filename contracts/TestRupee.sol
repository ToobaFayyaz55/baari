// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title Test Rupee
/// @notice Play money for trying Baari on a test network. It has no value and anyone can mint it.
contract TestRupee is ERC20("Test Rupee", "tPKR") {
    uint256 public constant CLAIM_AMOUNT = 100_000_00;

    /// @dev Two decimals, like rupees and paisa.
    function decimals() public pure override returns (uint8) {
        return 2;
    }

    /// @notice Gives the caller 100,000 test rupees.
    function claim() external {
        _mint(msg.sender, CLAIM_AMOUNT);
    }
}
