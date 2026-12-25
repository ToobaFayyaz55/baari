import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { getAddress, zeroAddress, type Address, type ContractErrorName } from "viem";

const { viem, networkHelpers } = await network.create();
const wallets = (await viem.getWalletClients()).slice(0, 5);

const DAY = 24n * 60n * 60n;
const CONTRIBUTION = 5_000_00n;
const State = { Joining: 0, Drawing: 1, Active: 2, Completed: 3, Cancelled: 4 };
const Payment = { Pending: 0, Paid: 1, Deducted: 2, Owed: 3, Settled: 4 };

const terms = {
  name: "Family committee",
  contribution: CONTRIBUTION,
  securityRounds: 1n,
  roundDuration: 30n * DAY,
  joinPeriod: 7n * DAY,
};

async function deploy() {
  const token = await viem.deployContract("TestRupee");
  const factory = await viem.deployContract("CommitteeFactory", [token.address]);
  return { token, factory };
}

type Setup = Awaited<ReturnType<typeof deploy>>;

async function create({ token, factory }: Setup, changes: Partial<typeof terms> = {}, count = 4) {
  const invited = wallets.slice(0, count).map((w) => w.account.address);
  await factory.write.create([{ ...terms, ...changes }, invited]);
  const [address] = await factory.read.committeesOf([invited[0], 0n, 1n]);
  const committee = await viem.getContractAt("Committee", address);
  for (const { account } of wallets) {
    await token.write.claim({ account });
    await token.write.approve([address, 2n ** 255n], { account });
  }
  return committee;
}

type Committee = Awaited<ReturnType<typeof create>>;
type ErrorName = ContractErrorName<Committee["abi"]>;

async function joinAll(committee: Committee, count = 4) {
  for (const { account } of wallets.slice(0, count)) await committee.write.join({ account });
}

/** A started committee of four. `order` holds the members in turn order. */
async function started(changes: Partial<typeof terms> = {}) {
  const setup = await deploy();
  const committee = await create(setup, changes);
  await joinAll(committee);
  await networkHelpers.mine(3);
  await committee.write.draw();
  const order = [...(await committee.read.members())];
  return { ...setup, committee, order };
}

async function playRound(committee: Committee, payers: Address[]) {
  for (const account of payers) await committee.write.pay({ account });
  await networkHelpers.time.increaseTo((await committee.read.roundDeadline()) + 1n);
  await committee.write.closeRound();
}

const fails = (committee: Committee, call: Promise<unknown>, error: ErrorName, args?: unknown[]) =>
  args
    ? viem.assertions.revertWithCustomErrorWithArgs(call, committee, error, args as never)
    : viem.assertions.revertWithCustomError(call, committee, error);

describe("Creating", () => {
  it("stores the terms and lists the committee for every invited member", async () => {
    const setup = await deploy();
    const committee = await create(setup, { securityRounds: 2n });
    const summary = await committee.read.summary();
    assert.equal(summary.name, "Family committee");
    assert.equal(summary.state, State.Joining);
    assert.equal(summary.securityDeposit, 2n * CONTRIBUTION);
    assert.equal(await setup.factory.read.isCommittee([committee.address]), true);
    for (const { account } of wallets.slice(0, 4)) {
      assert.deepEqual(await setup.factory.read.committeesOf([account.address, 0n, 10n]), [getAddress(committee.address)]);
    }
    assert.equal(await setup.factory.read.committeeCount([wallets[4].account.address]), 0n);
  });

  it("lists newest committees first, in pages", async () => {
    const setup = await deploy();
    const created = [];
    for (let i = 0; i < 3; i++) created.unshift(getAddress((await create(setup)).address));
    const me = wallets[0].account.address;
    assert.deepEqual(await setup.factory.read.committeesOf([me, 0n, 2n]), created.slice(0, 2));
    assert.deepEqual(await setup.factory.read.committeesOf([me, 2n, 2n]), created.slice(2));
    assert.deepEqual(await setup.factory.read.committeesOf([me, 9n, 2n]), []);
  });

  // Boundary values: just outside each allowed range.
  const invalid: [string, Partial<typeof terms>][] = [
    ["no contribution", { contribution: 0n }],
    ["no security deposit", { securityRounds: 0n }],
    ["a deposit larger than the remaining rounds", { securityRounds: 4n }],
    ["rounds under 5 minutes", { roundDuration: 299n }],
    ["rounds over 90 days", { roundDuration: 90n * DAY + 1n }],
    ["no time to join", { joinPeriod: 0n }],
    ["more than 30 days to join", { joinPeriod: 30n * DAY + 1n }],
    ["an empty name", { name: "" }],
    ["a name over 60 bytes", { name: "a".repeat(61) }],
  ];
  for (const [title, changes] of invalid) {
    it(`rejects ${title}`, async () => {
      const setup = await deploy();
      const reference = await create(setup);
      const invited = wallets.slice(0, 4).map((w) => w.account.address);
      await fails(reference, setup.factory.write.create([{ ...terms, ...changes }, invited]), "InvalidTerms");
    });
  }

  it("rejects groups of 1 and 13, and accepts 12", async () => {
    const setup = await deploy();
    const reference = await create(setup);
    const people = (count: number) =>
      Array.from({ length: count }, (_, i) => `0x${(i + 1).toString(16).padStart(40, "0")}` as Address);
    await fails(reference, setup.factory.write.create([terms, people(1)]), "InvalidTerms");
    await fails(reference, setup.factory.write.create([terms, people(13)]), "InvalidTerms");
    await setup.factory.write.create([terms, people(12)]);
  });

  it("rejects duplicate and empty addresses", async () => {
    const setup = await deploy();
    const reference = await create(setup);
    const me = getAddress(wallets[0].account.address);
    await fails(reference, setup.factory.write.create([terms, [me, me]]), "InvalidMember", [me]);
    await fails(reference, setup.factory.write.create([terms, [me, zeroAddress]]), "InvalidMember", [zeroAddress]);
  });
});

describe("Joining and the draw", () => {
  it("takes the deposit and refuses strangers and second joins", async () => {
    const setup = await deploy();
    const committee = await create(setup);
    const [me] = wallets;
    await committee.write.join({ account: me.account });
    assert.equal(await setup.token.read.balanceOf([committee.address]), CONTRIBUTION);
    await fails(committee, committee.write.join({ account: me.account }), "AlreadyJoined");
    await fails(committee, committee.write.join({ account: wallets[4].account }), "NotMember");
  });

  it("closes joining at the deadline and then allows cancelling with a full refund", async () => {
    const { token, factory } = await deploy();
    const committee = await create({ token, factory });
    const me = wallets[0].account;
    const before = await token.read.balanceOf([me.address]);
    await committee.write.join({ account: me });
    await fails(committee, committee.write.cancel(), "JoiningStillOpen");

    await networkHelpers.time.increaseTo((await committee.read.joinDeadline()) + 1n);
    await fails(committee, committee.write.join({ account: wallets[1].account }), "JoiningClosed");
    await committee.write.cancel({ account: wallets[4].account });
    await committee.write.withdraw({ account: me });
    assert.equal(await token.read.balanceOf([me.address]), before);
    assert.equal(await committee.read.state(), State.Cancelled);
  });

  it("waits for the chosen block, then keeps the same members in a new order", async () => {
    const committee = await create(await deploy());
    const invited = await committee.read.members();
    await joinAll(committee);
    await fails(committee, committee.write.draw(), "DrawNotReady");
    await networkHelpers.mine(3);
    await committee.write.draw();
    assert.equal(await committee.read.state(), State.Active);
    assert.deepEqual([...(await committee.read.members())].sort(), [...invited].sort());
    await fails(committee, committee.write.draw(), "WrongState", [State.Active]);
  });

  it("picks a new block when the old hash is no longer available", async () => {
    const committee = await create(await deploy());
    await joinAll(committee);
    const first = await committee.read.drawBlock();
    await networkHelpers.mine(300);
    await committee.write.draw();
    assert.equal(await committee.read.state(), State.Drawing);
    assert.ok((await committee.read.drawBlock()) > first);
    await networkHelpers.mine(3);
    await committee.write.draw();
    assert.equal(await committee.read.state(), State.Active);
  });
});

describe("Rounds", () => {
  it("gives the full pot to the member whose turn it is", async () => {
    const { committee, order } = await started();
    await playRound(committee, order);
    assert.equal(await committee.read.claimable([order[0]]), 4n * CONTRIBUTION);
    assert.equal(await committee.read.currentRound(), 1n);
  });

  it("can close early once everyone has paid, but not before", async () => {
    const { committee, order } = await started();
    for (const account of order.slice(0, 3)) await committee.write.pay({ account });
    await fails(committee, committee.write.closeRound(), "RoundStillOpen");
    await committee.write.pay({ account: order[3] });
    await committee.write.closeRound();
    assert.equal(await committee.read.currentRound(), 1n);
  });

  it("refuses double payments and strangers", async () => {
    const { committee, order } = await started();
    await committee.write.pay({ account: order[0] });
    await fails(committee, committee.write.pay({ account: order[0] }), "AlreadyPaid");
    await fails(committee, committee.write.pay({ account: wallets[4].account }), "NotMember");
  });

  it("gives the next round its full length when a round is closed late", async () => {
    const { committee, order } = await started();
    for (const account of order) await committee.write.pay({ account });
    await networkHelpers.time.increase(100n * DAY);
    await committee.write.closeRound();
    const now = BigInt(await networkHelpers.time.latest());
    assert.equal(await committee.read.roundDeadline(), now + terms.roundDuration);
  });

  it("returns every deposit after the last round", async () => {
    const { token, committee, order } = await started();
    for (let round = 0; round < 4; round++) await playRound(committee, order);
    assert.equal(await committee.read.state(), State.Completed);
    for (const account of order) await committee.write.withdraw({ account });
    for (const account of order) assert.equal(await token.read.balanceOf([account]), 100_000_00n);
    await fails(committee, committee.write.withdraw({ account: order[0] }), "NothingToWithdraw");
    await fails(committee, committee.write.pay({ account: order[0] }), "WrongState", [State.Completed]);
  });
});

describe("Missed payments", () => {
  it("uses the security deposit first, so the recipient still gets the full pot", async () => {
    const { committee, order } = await started();
    await playRound(committee, order.filter((a) => a !== order[2]));
    assert.equal(await committee.read.claimable([order[0]]), 4n * CONTRIBUTION);
    assert.equal(await committee.read.security([order[2]]), 0n);
    assert.equal((await committee.read.ledger())[0][2], Payment.Deducted);
  });

  it("records a debt to that round's recipient when the deposit is used up", async () => {
    const { committee, order } = await started();
    const payers = order.filter((a) => a !== order[3]);
    await playRound(committee, payers);
    await playRound(committee, payers);
    assert.equal(await committee.read.claimable([order[1]]), 3n * CONTRIBUTION);
    assert.equal(await committee.read.debts([1n, order[3]]), CONTRIBUTION);
    assert.equal((await committee.read.ledger())[1][3], Payment.Owed);
  });

  it("lets a member settle a debt and refill the deposit", async () => {
    const { token, committee, order } = await started();
    const late = order[3];
    const payers = order.filter((a) => a !== late);
    await playRound(committee, payers);
    await playRound(committee, payers);
    const before = await token.read.balanceOf([late]);

    await committee.write.settle([10n * CONTRIBUTION], { account: late });
    // One contribution to the recipient of round 2, one back into the deposit, and nothing more.
    assert.equal(before - (await token.read.balanceOf([late])), 2n * CONTRIBUTION);
    assert.equal(await committee.read.claimable([order[1]]), 4n * CONTRIBUTION);
    assert.equal(await committee.read.security([late]), CONTRIBUTION);
    assert.equal((await committee.read.ledger())[1][3], Payment.Settled);
    await fails(committee, committee.write.settle([CONTRIBUTION], { account: late }), "NothingToSettle");
  });

  it("repays debts from the late member's own pot before paying them", async () => {
    const { committee, order } = await started();
    const late = order[2];
    const payers = order.filter((a) => a !== late);
    await playRound(committee, payers); // covered by the deposit
    await playRound(committee, payers); // owed to order[1]
    await playRound(committee, payers); // the late member's own turn: the pot holds 3 contributions
    assert.equal(await committee.read.claimable([order[1]]), 4n * CONTRIBUTION);
    assert.equal(await committee.read.debtOf([late]), 0n);
    assert.equal(await committee.read.security([late]), CONTRIBUTION); // protects the last round
    assert.equal(await committee.read.claimable([late]), CONTRIBUTION);
  });

  it("takes a missed payment from money the member has not withdrawn yet", async () => {
    const { committee, order } = await started();
    await playRound(committee, order);
    const payers = order.slice(1);
    await playRound(committee, payers);
    await playRound(committee, payers);
    assert.equal(await committee.read.claimable([order[0]]), 3n * CONTRIBUTION);
    assert.equal(await committee.read.debtOf([order[0]]), 0n);
  });

  it("accepts a debt repayment after the committee has ended", async () => {
    const { committee, order } = await started();
    await playRound(committee, order);
    await committee.write.withdraw({ account: order[0] });
    for (let round = 1; round < 4; round++) await playRound(committee, order.slice(1));
    assert.equal(await committee.read.state(), State.Completed);
    assert.equal(await committee.read.debtOf([order[0]]), 2n * CONTRIBUTION);
    await committee.write.settle([2n * CONTRIBUTION], { account: order[0] });
    assert.equal(await committee.read.debtOf([order[0]]), 0n);
  });

  it("never keeps more security than the rounds that are left", async () => {
    const { committee, order } = await started({ securityRounds: 3n });
    const late = order[2];
    for (let round = 0; round < 3; round++) await playRound(committee, order.filter((a) => a !== late));
    // One round is left, so one contribution is enough. The rest of the pot goes to the member.
    assert.equal(await committee.read.security([late]), CONTRIBUTION);
    assert.equal(await committee.read.claimable([late]), 3n * CONTRIBUTION);
  });

  it("repays the member's own debt before a withdrawal", async () => {
    const { token, committee, order } = await started();
    const [, second, , last] = order;
    await playRound(committee, order.filter((a) => a !== last));
    await playRound(committee, order.filter((a) => a !== last)); // last now owes second
    await committee.write.withdraw({ account: second });
    await playRound(committee, order.filter((a) => a !== second));
    await playRound(committee, order.filter((a) => a !== second)); // second owes last, and last repays second
    assert.equal(await committee.read.claimable([second]), CONTRIBUTION);
    assert.equal(await committee.read.debtOf([second]), CONTRIBUTION);

    const before = await token.read.balanceOf([second]);
    await committee.write.withdraw({ account: second });
    assert.equal(await token.read.balanceOf([second]), before);
    assert.equal(await committee.read.debtOf([second]), 0n);
  });
});
