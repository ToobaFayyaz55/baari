// Fills a fresh local chain with the contracts and three committees at different stages.
import { network } from "hardhat";
import { getAddress } from "viem";
import { deployments } from "../web/src/contracts/deployments.ts";

const { viem, networkHelpers } = await network.create();
const wallets = await viem.getWalletClients();
const people = wallets.slice(0, 5).map((w) => w.account.address);
const local = deployments[31337]!;

const token = await viem.deployContract("TestRupee");
const factory = await viem.deployContract("CommitteeFactory", [token.address]);
if (getAddress(token.address) !== getAddress(local.token) || getAddress(factory.address) !== getAddress(local.factory)) {
  throw new Error("The local chain was already in use. Restart `npm run chain` and run this again.");
}

const DAY = 86_400n;
async function create(name: string, contribution: bigint, securityRounds: bigint, count: number) {
  const invited = people.slice(0, count);
  await factory.write.create([
    { name, contribution, securityRounds, roundDuration: 30n * DAY, joinPeriod: 7n * DAY },
    invited,
  ]);
  const [address] = await factory.read.committeesOf([invited[0], 0n, 1n]);
  return viem.getContractAt("Committee", address);
}

for (const account of people) await token.write.claim({ account });

const invitation = await create("Office lunch group", 2_000_00n, 1n, 3);
await token.write.approve([invitation.address, 2n ** 200n], { account: people[1] });
await invitation.write.join({ account: people[1] });

const running = await create("Hostel friends", 5_000_00n, 2n, 5);
for (const account of people) {
  await token.write.approve([running.address, 2n ** 200n], { account });
  await running.write.join({ account });
}
await networkHelpers.mine(3);
await running.write.draw();
const order = await running.read.members();
const last = order[4];
for (let round = 0; round < 2; round++) {
  for (const account of order) {
    if (round === 1 && account === last) continue; // one missed payment, covered by the deposit
    await running.write.pay({ account });
  }
  await networkHelpers.time.increaseTo((await running.read.roundDeadline()) + 1n);
  await running.write.closeRound();
}
await running.write.withdraw({ account: order[0] });
await running.write.pay({ account: order[1] });
await running.write.pay({ account: order[3] });

console.log(`Token      ${token.address}\nFactory    ${factory.address}`);
console.log(`Committees ${invitation.address} (joining)\n           ${running.address} (round 3 of 5)`);
