// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @title Committee
/// @notice A savings committee (ROSCA). Every round all members pay the same contribution and one member
/// receives the whole pot. After as many rounds as there are members, everyone has received it once.
///
/// The contract holds the money, so there is no organiser to trust. Each member also locks a security
/// deposit. A missed payment is taken from that deposit first. What the deposit cannot cover is recorded
/// as a debt to the member whose pot came up short.
///
/// Nobody has special rights here: there is no owner, no pause and no upgrade.
contract Committee is ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Terms {
        string name;
        uint256 contribution; // paid by every member in every round
        uint256 securityRounds; // size of the security deposit, counted in contributions
        uint256 roundDuration; // seconds
        uint256 joinPeriod; // seconds members have to join
    }

    enum State {
        Joining,
        Drawing,
        Active,
        Completed,
        Cancelled
    }

    enum Payment {
        Pending, // not paid yet
        Paid, // paid by the member
        Deducted, // taken from the member's security, unclaimed money or own pot
        Owed, // at least partly unpaid
        Settled // was owed, paid back later
    }

    struct MemberView {
        address account;
        bool joined;
        uint256 security;
        uint256 claimable;
        uint256 debt;
    }

    struct Summary {
        string name;
        State state;
        uint256 contribution;
        uint256 securityDeposit;
        uint256 roundDuration;
        uint256 joinDeadline;
        uint256 drawBlock;
        uint256 currentRound;
        uint256 roundDeadline;
    }

    uint256 public constant MIN_MEMBERS = 2;
    uint256 public constant MAX_MEMBERS = 12;
    uint256 public constant MIN_ROUND_DURATION = 5 minutes;
    uint256 public constant MAX_ROUND_DURATION = 90 days;
    uint256 public constant MAX_JOIN_PERIOD = 30 days;

    IERC20 public immutable token;
    uint256 public immutable contribution;
    uint256 public immutable securityDeposit;
    uint256 public immutable roundDuration;
    uint256 public immutable joinDeadline;
    string public name;

    State public state;
    uint256 public joinedCount;
    /// @notice The hash of this block decides the turn order.
    uint256 public drawBlock;
    /// @notice Counts from 0. Equals the number of members once the committee is completed.
    uint256 public currentRound;
    uint256 public roundDeadline;
    uint256 public paidCount;

    /// @dev In invitation order until the draw, in turn order after it.
    address[] private _members;
    mapping(address account => bool) public isInvited;
    mapping(address account => bool) public hasJoined;
    mapping(address account => uint256) public security;
    mapping(address account => uint256) public claimable;
    mapping(uint256 round => mapping(address account => Payment)) public payments;
    /// @notice What a member still owes to the recipient of a round.
    mapping(uint256 round => mapping(address account => uint256)) public debts;

    event Joined(address indexed member);
    event DrawScheduled(uint256 drawBlock);
    event TurnsDrawn(address[] order);
    event Contributed(uint256 indexed round, address indexed member);
    event PaymentMissed(uint256 indexed round, address indexed member, uint256 covered, uint256 owed);
    event RoundClosed(uint256 indexed round, address indexed recipient, uint256 pot);
    event DebtRepaid(uint256 indexed round, address indexed from, address indexed to, uint256 amount);
    event Withdrawn(address indexed member, uint256 amount);
    event Completed();
    event Cancelled();

    error InvalidTerms();
    error InvalidMember(address account);
    error NotMember();
    error WrongState(State current);
    error AlreadyJoined();
    error AlreadyPaid();
    error JoiningClosed();
    error JoiningStillOpen();
    error DrawNotReady();
    error RoundStillOpen();
    error NothingToSettle();
    error NothingToWithdraw();

    modifier inState(State expected) {
        if (state != expected) revert WrongState(state);
        _;
    }

    constructor(IERC20 token_, Terms memory terms, address[] memory invited) {
        uint256 count = invited.length;
        if (
            count < MIN_MEMBERS || count > MAX_MEMBERS || terms.contribution == 0 || terms.securityRounds == 0
                || terms.securityRounds > count - 1 || terms.roundDuration < MIN_ROUND_DURATION
                || terms.roundDuration > MAX_ROUND_DURATION || terms.joinPeriod == 0
                || terms.joinPeriod > MAX_JOIN_PERIOD || bytes(terms.name).length == 0
                || bytes(terms.name).length > 60
        ) revert InvalidTerms();

        for (uint256 i = 0; i < count; i++) {
            address account = invited[i];
            if (account == address(0) || isInvited[account]) revert InvalidMember(account);
            isInvited[account] = true;
        }

        token = token_;
        name = terms.name;
        contribution = terms.contribution;
        securityDeposit = terms.contribution * terms.securityRounds;
        roundDuration = terms.roundDuration;
        joinDeadline = block.timestamp + terms.joinPeriod;
        _members = invited;
    }

    // ------------------------------------------------------------- starting

    /// @notice Accept the invitation by locking the security deposit.
    function join() external nonReentrant inState(State.Joining) {
        if (!isInvited[msg.sender]) revert NotMember();
        if (hasJoined[msg.sender]) revert AlreadyJoined();
        if (block.timestamp > joinDeadline) revert JoiningClosed();

        hasJoined[msg.sender] = true;
        security[msg.sender] = securityDeposit;
        joinedCount++;
        emit Joined(msg.sender);

        if (joinedCount == _members.length) {
            state = State.Drawing;
            _scheduleDraw();
        }
        token.safeTransferFrom(msg.sender, address(this), securityDeposit);
    }

    /// @notice If someone never joined, anyone can cancel after the deadline. Deposits become claimable.
    function cancel() external inState(State.Joining) {
        if (block.timestamp <= joinDeadline) revert JoiningStillOpen();
        state = State.Cancelled;
        _releaseSecurity();
        emit Cancelled();
    }

    /// @notice Shuffles the turn order and starts the first round. Anyone can call it.
    /// @dev The block is chosen before its hash exists, so the last member to join cannot pick a good
    /// moment. Only a block's proposer has a small influence on its hash.
    function draw() external inState(State.Drawing) {
        if (block.number <= drawBlock) revert DrawNotReady();
        bytes32 seed = blockhash(drawBlock);
        if (seed == 0) {
            // Hashes are only available for 256 blocks. Pick a new block if nobody called in time.
            _scheduleDraw();
            return;
        }

        for (uint256 i = _members.length - 1; i > 0; i--) {
            uint256 j = uint256(keccak256(abi.encode(seed, address(this), i))) % (i + 1);
            (_members[i], _members[j]) = (_members[j], _members[i]);
        }

        state = State.Active;
        roundDeadline = block.timestamp + roundDuration;
        emit TurnsDrawn(_members);
    }

    // --------------------------------------------------------------- rounds

    /// @notice Pay this round's contribution.
    /// @dev A late payment is accepted until someone closes the round.
    function pay() external nonReentrant inState(State.Active) {
        if (!isInvited[msg.sender]) revert NotMember();
        if (payments[currentRound][msg.sender] != Payment.Pending) revert AlreadyPaid();

        payments[currentRound][msg.sender] = Payment.Paid;
        paidCount++;
        emit Contributed(currentRound, msg.sender);
        token.safeTransferFrom(msg.sender, address(this), contribution);
    }

    /// @notice Give the pot to this round's recipient and start the next round. Anyone can call it once
    /// everybody has paid or the deadline has passed.
    function closeRound() external inState(State.Active) {
        uint256 round = currentRound;
        uint256 count = _members.length;
        if (paidCount < count && block.timestamp <= roundDeadline) revert RoundStillOpen();

        address recipient = _members[round];
        uint256 pot = paidCount * contribution;
        for (uint256 i = 0; i < count; i++) {
            address member = _members[i];
            if (payments[round][member] == Payment.Paid) continue;
            if (member == recipient) {
                // The recipient's own missed payment simply makes the recipient's pot smaller.
                payments[round][member] = Payment.Deducted;
                emit PaymentMissed(round, member, contribution, 0);
            } else {
                pot += _coverMissedPayment(round, member);
            }
        }

        currentRound = round + 1;
        paidCount = 0;
        emit RoundClosed(round, recipient, pot);

        // The recipient first repays old debts, then refills the deposit that protects later rounds.
        uint256 rest = _repayDebts(recipient, pot);
        rest -= _refillSecurity(recipient, rest);
        claimable[recipient] += rest;

        if (currentRound == count) {
            state = State.Completed;
            _releaseSecurity();
            emit Completed();
        } else {
            // A round that is closed late must not shorten the next one.
            roundDeadline = Math.max(roundDeadline, block.timestamp) + roundDuration;
        }
    }

    /// @notice Repay debts, oldest first, then refill the security deposit. Takes at most `maxAmount`.
    function settle(uint256 maxAmount) external nonReentrant {
        if (state != State.Active && state != State.Completed) revert WrongState(state);
        if (!isInvited[msg.sender]) revert NotMember();

        uint256 rest = _repayDebts(msg.sender, maxAmount);
        if (state == State.Active) rest -= _refillSecurity(msg.sender, rest);
        uint256 used = maxAmount - rest;
        if (used == 0) revert NothingToSettle();
        token.safeTransferFrom(msg.sender, address(this), used);
    }

    /// @notice Withdraw everything that belongs to the caller. Unpaid debts are repaid from it first.
    /// @dev Members collect their own money, so one failing transfer can never block a round.
    function withdraw() external nonReentrant {
        uint256 amount = claimable[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        claimable[msg.sender] = 0;

        amount = _repayDebts(msg.sender, amount);
        emit Withdrawn(msg.sender, amount);
        token.safeTransfer(msg.sender, amount);
    }

    // ---------------------------------------------------------------- views

    function members() external view returns (address[] memory) {
        return _members;
    }

    function summary() external view returns (Summary memory) {
        return Summary({
            name: name,
            state: state,
            contribution: contribution,
            securityDeposit: securityDeposit,
            roundDuration: roundDuration,
            joinDeadline: joinDeadline,
            drawBlock: drawBlock,
            currentRound: currentRound,
            roundDeadline: roundDeadline
        });
    }

    function memberViews() external view returns (MemberView[] memory list) {
        uint256 count = _members.length;
        list = new MemberView[](count);
        for (uint256 i = 0; i < count; i++) {
            address account = _members[i];
            list[i] = MemberView({
                account: account,
                joined: hasJoined[account],
                security: security[account],
                claimable: claimable[account],
                debt: debtOf(account)
            });
        }
    }

    /// @notice Payment status of every member in every round. Members are in turn order.
    function ledger() external view returns (Payment[][] memory rounds) {
        uint256 count = _members.length;
        rounds = new Payment[][](count);
        for (uint256 round = 0; round < count; round++) {
            rounds[round] = new Payment[](count);
            for (uint256 i = 0; i < count; i++) {
                rounds[round][i] = payments[round][_members[i]];
            }
        }
    }

    function debtOf(address account) public view returns (uint256 total) {
        for (uint256 round = 0; round < currentRound; round++) {
            total += debts[round][account];
        }
    }

    // ------------------------------------------------------------- internal

    function _scheduleDraw() private {
        drawBlock = block.number + 2;
        emit DrawScheduled(drawBlock);
    }

    function _coverMissedPayment(uint256 round, address member) private returns (uint256 covered) {
        uint256 fromSecurity = Math.min(security[member], contribution);
        uint256 fromClaimable = Math.min(claimable[member], contribution - fromSecurity);
        security[member] -= fromSecurity;
        claimable[member] -= fromClaimable;
        covered = fromSecurity + fromClaimable;

        uint256 owed = contribution - covered;
        debts[round][member] = owed;
        payments[round][member] = owed == 0 ? Payment.Deducted : Payment.Owed;
        emit PaymentMissed(round, member, covered, owed);
    }

    /// @return rest What is left of `amount` after repaying debts.
    function _repayDebts(address member, uint256 amount) private returns (uint256 rest) {
        rest = amount;
        for (uint256 round = 0; round < currentRound && rest > 0; round++) {
            uint256 owed = debts[round][member];
            if (owed == 0) continue;
            uint256 repaid = Math.min(owed, rest);
            address creditor = _members[round];
            rest -= repaid;
            debts[round][member] = owed - repaid;
            claimable[creditor] += repaid;
            if (repaid == owed) payments[round][member] = Payment.Settled;
            emit DebtRepaid(round, member, creditor, repaid);
        }
    }

    /// @dev A member never needs more security than the contributions that are still ahead.
    function _refillSecurity(address member, uint256 available) private returns (uint256 used) {
        uint256 target = Math.min(securityDeposit, (_members.length - currentRound) * contribution);
        uint256 current = security[member];
        if (current >= target) return 0;
        used = Math.min(target - current, available);
        security[member] = current + used;
    }

    function _releaseSecurity() private {
        for (uint256 i = 0; i < _members.length; i++) {
            address member = _members[i];
            claimable[member] += security[member];
            security[member] = 0;
        }
    }
}
