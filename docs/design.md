# How Baari works

## Life of a committee

1. **Create.** Anyone enters the terms and the members' addresses. The terms can never change.
2. **Join.** Each invited member locks the security deposit. If someone does not join in time, anyone can cancel and all deposits are released.
3. **Draw.** When the last member joins, the contract picks a block two blocks ahead. The hash of that block shuffles the turns.
4. **Rounds.** Every member pays the contribution. Once all have paid, or the deadline has passed, anyone can close the round. The pot is credited to the member whose turn it is.
5. **End.** After the last round, what is left of each deposit is released.

## When a payment is missed

The contract looks for the money in this order:

1. the member's security deposit
2. money the member has not withdrawn yet
3. if that is not enough, the rest becomes a debt to the member whose pot came up short

A debt is repaid from the late member's own pot when their turn comes, from any withdrawal, or when they settle it. A member who takes their pot also refills their deposit from it, because the rounds after a member's turn are the risky ones.

### The largest possible loss

In a group of `n` members with a deposit of `s` contributions, one member who quits can cost the others at most `n - 1 - s` contributions. The worst case is the member with the first turn, who still has `n - 1` payments ahead.

With `s = n - 1` the loss is zero, but then the first member locks almost as much as they receive. That is the real trade-off of a committee: a smaller deposit means more trust. Baari does not hide it. The form shows the amount before the committee is created. If several members quit, their losses add up.

## Security decisions

| Risk | What the contract does |
|---|---|
| Someone with special rights takes the money | There is no owner, no pause and no upgrade |
| Reentrancy | State changes before transfers, and functions that move tokens use OpenZeppelin's `ReentrancyGuard` |
| One failing transfer blocks everybody | Members withdraw their own money. Closing a round transfers nothing |
| A harmful token | The factory accepts one token, fixed when it is deployed |
| A problem in one group reaches another | Every committee is a separate contract with its own balance |
| The last member to join picks a good moment for the draw | The draw uses a block that does not exist yet |
| The draw is called too late (hashes last 256 blocks) | A new block is picked |
| A round closed late shortens the next one | The next deadline counts from the closing time |
| Loops that run out of gas | At most 12 members |
| Unlimited token approvals | The app approves only the amount of the current step |

## Known limits

- The proposer of the chosen block can influence its hash a little. For real money, a verifiable random function such as Chainlink VRF would be the better choice.
- A contract cannot make anyone pay. Debts beyond the deposit are recorded, not enforced.
- Members are wallet addresses. The contract cannot tell whether two addresses belong to the same person, so a group should know its members.
- All amounts and addresses are public on the blockchain.
- The contracts have not been audited. Use them with test money only.
