import type { Address } from "viem";

export type Deployment = {
  token: Address;
  factory: Address;
  /** A committee visitors can look at without a wallet. */
  example?: Address;
};

/** Where the contracts live, by chain id. */
export const deployments: Record<number, Deployment | undefined> = {
  // Sepolia, deployed on 26 December 2026. To deploy your own copy, run `npm run deploy:sepolia`.
  11155111: {
    token: "0xFbFE435Cb8848cE334b9C9B9dF8a0173C29965c1",
    factory: "0x8d634F7Aa024B74A0DD9f1B704ABD0D2EB260b97",
  },
  // Local Hardhat chain: these addresses are always the same on a fresh chain.
  31337: {
    token: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
    factory: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
  },
};
