import { useQueryClient } from "@tanstack/react-query";
import { createTestClient, http } from "viem";
import { hardhat } from "viem/chains";
import { useConnect, useConnection } from "wagmi";
import { config } from "../wagmi";

const chain = createTestClient({ chain: hardhat, mode: "hardhat", transport: http() });

/** Only in local development: switch between test accounts and move the chain's clock. */
export function DevTools() {
  const queryClient = useQueryClient();
  const { connector } = useConnection();
  const { mutate: connect } = useConnect();
  const accounts = config.connectors.filter((c) => c.type === "mock");

  async function skip(seconds: number, blocks: number) {
    if (seconds) await chain.increaseTime({ seconds });
    await chain.mine({ blocks });
    await queryClient.invalidateQueries();
  }

  return (
    <aside className="devtools" aria-label="Local test tools">
      <strong>Local chain</strong>
      {accounts.map((account, i) => (
        <button
          key={account.uid}
          aria-pressed={connector?.uid === account.uid}
          onClick={() => connect({ connector: account, chainId: hardhat.id })}
        >
          Account {i + 1}
        </button>
      ))}
      <button onClick={() => skip(0, 3)}>Mine 3 blocks</button>
      <button onClick={() => skip(30 * 86_400 + 1, 1)}>Skip 30 days</button>
    </aside>
  );
}
