// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/src/Test.sol";
import {Committee} from "../contracts/Committee.sol";
import {CommitteeFactory} from "../contracts/CommitteeFactory.sol";
import {TestRupee} from "../contracts/TestRupee.sol";

/// Fuzz tests: random groups and random behaviour, with rules that must hold every time.
contract CommitteeFuzzTest is Test {
    uint256 constant CONTRIBUTION = 5_000_00;
    uint256 constant START_MONEY = 1_000_000_00;

    TestRupee token;
    CommitteeFactory factory;

    function setUp() public {
        token = new TestRupee();
        factory = new CommitteeFactory(token);
    }

    /// Whatever members do, the contract holds exactly the money it owes.
    function testFuzz_MoneyAlwaysAddsUp(uint256 seed) public {
        uint256 count = bound(seed, 2, 12);
        Committee committee = _start(count, bound(seed >> 8, 1, count - 1), seed);

        for (uint256 step = 0; step < 60; step++) {
            uint256 random = uint256(keccak256(abi.encode(seed, step)));
            address member = committee.members()[(random >> 8) % count];
            uint256 action = random % 8;

            vm.startPrank(member);
            if (action < 4) {
                try committee.pay() {} catch {}
            } else if (action == 4) {
                try committee.withdraw() {} catch {}
            } else if (action == 5) {
                try committee.settle((random >> 16) % (3 * CONTRIBUTION)) {} catch {}
            } else {
                vm.warp(block.timestamp + 1 days + 1);
                try committee.closeRound() {} catch {}
            }
            vm.stopPrank();
            _checkBooks(committee);
        }

        while (committee.state() == Committee.State.Active) {
            vm.warp(committee.roundDeadline() + 1);
            committee.closeRound();
            _checkBooks(committee);
        }

        // Everyone can take their money out, and nothing is left behind.
        for (uint256 pass = 0; pass < count; pass++) {
            _withdrawAll(committee);
        }
        assertEq(token.balanceOf(address(committee)), 0, "money stuck in the contract");
    }

    /// If everyone pays, everyone gets back exactly what they put in.
    function testFuzz_HonestGroupBreaksEven(uint256 seed) public {
        uint256 count = bound(seed, 2, 12);
        Committee committee = _start(count, bound(seed >> 8, 1, count - 1), seed);
        _playOut(committee, address(0), 0);
        _withdrawAll(committee);

        address[] memory members = committee.members();
        for (uint256 i = 0; i < count; i++) {
            assertEq(token.balanceOf(members[i]), START_MONEY);
        }
    }

    /// With the largest deposit, a member who stops paying costs the others nothing.
    function testFuzz_FullSecurityProtectsEveryone(uint256 seed) public {
        uint256 count = bound(seed, 2, 12);
        Committee committee = _start(count, count - 1, seed);
        address[] memory members = committee.members();
        address quitter = members[(seed >> 16) % count];
        _playOut(committee, quitter, (seed >> 32) % count);
        _withdrawAll(committee);

        for (uint256 i = 0; i < count; i++) {
            assertEq(token.balanceOf(members[i]), START_MONEY, "a member gained or lost money");
        }
    }

    /// With a smaller deposit, one quitter can cost the group at most the contributions the deposit
    /// does not cover. The app shows this number before a committee is created.
    function testFuzz_LossFromOneQuitterIsLimited(uint256 seed) public {
        uint256 count = bound(seed, 2, 12);
        uint256 securityRounds = bound(seed >> 8, 1, count - 1);
        Committee committee = _start(count, securityRounds, seed);
        address quitter = committee.members()[(seed >> 16) % count];
        _playOut(committee, quitter, (seed >> 32) % count);

        assertLe(committee.debtOf(quitter), (count - 1 - securityRounds) * CONTRIBUTION);
    }

    /// The draw only changes the order. Nobody is lost or doubled.
    function testFuzz_DrawKeepsEveryMember(uint256 seed) public {
        uint256 count = bound(seed, 2, 12);
        address[] memory members = _start(count, 1, seed).members();
        assertEq(members.length, count);
        for (uint256 i = 0; i < count; i++) {
            uint256 found;
            for (uint256 j = 0; j < count; j++) {
                if (members[j] == _account(i)) found++;
            }
            assertEq(found, 1);
        }
    }

    // -------------------------------------------------------------- helpers

    function _account(uint256 i) private pure returns (address) {
        return address(uint160(0x1000 + i));
    }

    function _start(uint256 count, uint256 securityRounds, uint256 seed) private returns (Committee committee) {
        address[] memory invited = new address[](count);
        for (uint256 i = 0; i < count; i++) {
            invited[i] = _account(i);
        }
        committee = Committee(
            factory.create(Committee.Terms("Fuzz", CONTRIBUTION, securityRounds, 1 days, 1 days), invited)
        );
        for (uint256 i = 0; i < count; i++) {
            deal(address(token), invited[i], START_MONEY);
            vm.startPrank(invited[i]);
            token.approve(address(committee), type(uint256).max);
            committee.join();
            vm.stopPrank();
        }
        uint256 drawBlock = committee.drawBlock();
        vm.roll(drawBlock + 1);
        vm.setBlockhash(drawBlock, keccak256(abi.encode(seed)));
        committee.draw();
    }

    /// Plays all rounds. `quitter` stops paying from round `quitRound` on and withdraws whatever is possible.
    function _playOut(Committee committee, address quitter, uint256 quitRound) private {
        address[] memory members = committee.members();
        for (uint256 round = 0; round < members.length; round++) {
            for (uint256 i = 0; i < members.length; i++) {
                if (members[i] == quitter && round >= quitRound) continue;
                vm.prank(members[i]);
                committee.pay();
            }
            vm.warp(committee.roundDeadline() + 1);
            committee.closeRound();
            if (quitter != address(0) && committee.claimable(quitter) > 0) {
                vm.prank(quitter);
                committee.withdraw();
            }
        }
        assertEq(uint256(committee.state()), uint256(Committee.State.Completed));
    }

    function _withdrawAll(Committee committee) private {
        address[] memory members = committee.members();
        for (uint256 i = 0; i < members.length; i++) {
            if (committee.claimable(members[i]) == 0) continue;
            vm.prank(members[i]);
            committee.withdraw();
        }
    }

    function _checkBooks(Committee committee) private view {
        uint256 owed = committee.paidCount() * CONTRIBUTION;
        Committee.MemberView[] memory list = committee.memberViews();
        for (uint256 i = 0; i < list.length; i++) {
            owed += list[i].security + list[i].claimable;
            if (list[i].debt > 0) assertEq(list[i].security, 0, "debt while security was available");
        }
        assertEq(token.balanceOf(address(committee)), owed, "books do not match the balance");
    }
}
