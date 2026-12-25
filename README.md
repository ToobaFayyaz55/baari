# Baari

A savings committee run by a smart contract instead of an organiser.

In Pakistan and many other countries, friends and colleagues save together in a *committee*. Everyone pays the same amount each month, and each month one member receives the whole pot. It works on trust, and it fails in two ways: the organiser disappears with the money, or a member with an early turn stops paying.

In Baari (Urdu for "turn"), a contract on Ethereum holds the money, draws the turns by lot, and covers missed payments from a security deposit. It is a personal project that uses test money only.

![A committee in its third round](docs/register.png)

## Features

- Start a committee with 2 to 12 members, with your own amount, round length and deposit size.
- See the largest possible loss before anyone joins.
- Follow a register of who paid, who missed, and whose turn it is.
- Settle a debt, withdraw your money, and get the deposit back at the end.
- No owner or admin account. The rules are the same for everyone, including the person who started the committee.

## Try it

**Live app:** https://toobafayyaz55.github.io/baari/

You need a browser wallet such as [MetaMask](https://metamask.io) on the Sepolia test network, and a little free Sepolia ETH from a faucet for the network fee. Test rupees come from the button at the top of the app. Never use a wallet that holds real money for testing.

| Contract on Sepolia | Address |
|---|---|
| CommitteeFactory | [`0x8d634F7Aa024B74A0DD9f1B704ABD0D2EB260b97`](https://sepolia.etherscan.io/address/0x8d634F7Aa024B74A0DD9f1B704ABD0D2EB260b97) |
| TestRupee | [`0xFbFE435Cb8848cE334b9C9B9dF8a0173C29965c1`](https://sepolia.etherscan.io/address/0xFbFE435Cb8848cE334b9C9B9dF8a0173C29965c1) |

## Technology

Solidity, OpenZeppelin, Hardhat 3, React, TypeScript, Vite, wagmi and viem, Playwright.

## Run it

You need [Node.js](https://nodejs.org) 22.13 or newer and [Git](https://git-scm.com). On Windows, double-click `run-local.bat`. Otherwise:

```bash
npm ci
npm run chain     # a local blockchain, keep this terminal open
npm run seed      # in a second terminal: contracts and sample committees
npm run dev       # opens on http://127.0.0.1:5173
```

No wallet is needed locally. The bar at the bottom switches between five test accounts and moves the blockchain's clock forward, so a five-month committee takes a minute.

To deploy your own copy to Sepolia, run `npm run deploy:sepolia`, or `deploy-sepolia.bat` on Windows. The wallet signs in the browser, so no private key is stored in the project.

## Tests

```bash
npm run compile
npm test                            # contracts
npx playwright install chromium     # once
npm run test:e2e                    # browser
```

- **30 contract tests** in TypeScript cover each rule, the limits of every setting, and every way a payment can be missed.
- **5 fuzz tests** in Solidity play 256 random committees each. They check that the contract always holds exactly the money it owes, that an honest group breaks even, and that the loss from one quitter never exceeds the amount shown in the app.
- **6 browser tests** run whole committees through the app, including a member who stops paying.

To check that the contract tests can fail, eight faults were put into the contract, one at a time. The first run caught six. Two tests were added for the others, and now all eight are caught:

| Fault | Caught by |
|---|---|
| A round can be closed before the deadline | Unit test |
| The deposit is not refilled from the pot | Unit test |
| The deposit is refilled beyond the remaining rounds | Added unit test |
| A withdrawal ignores the member's debts | Added unit test |
| Deposits are released twice | Fuzz test |
| A late closing shortens the next round | Unit test |
| The draw loses a member | Unit and fuzz tests |
| A stranger can pay into a committee | Unit test |

## Project structure

```
contracts/    Committee, CommitteeFactory and the test token
test/         contract tests (.ts) and fuzz tests (.t.sol)
web/          React app
e2e/          browser tests
scripts/      sample data, and ABI export for the app
docs/         how the contracts work, security decisions and limits
```

[How Baari works](docs/design.md) explains the rules, the security decisions and the known limits.
