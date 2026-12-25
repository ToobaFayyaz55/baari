import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { erc20Abi, type Abi, type Address, type Hash } from "viem";
import { useConnection, useConfig } from "wagmi";
import { readContract, simulateContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { errorMessage } from "./errors";
import { useDeployment } from "./deployment";

type Call = {
  address: Address;
  abi: Abi | readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
  /** Test rupees the called contract will take from the account. */
  spends?: bigint;
};

/** Sends a contract call, asking for the token approval first when it is needed. */
export function useTransaction() {
  const config = useConfig();
  const queryClient = useQueryClient();
  const { address: account } = useConnection();
  const { deployment, chainId } = useDeployment();
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function confirm(hash: Hash) {
    const receipt = await waitForTransactionReceipt(config, { hash, chainId: chainId as never });
    if (receipt.status !== "success") throw new Error("The transaction failed. Nothing was changed.");
    return receipt;
  }

  async function run(call: Call) {
    if (!account || !deployment || status) return null;
    setError(null);
    try {
      if (call.spends) {
        const token = { address: deployment.token, abi: erc20Abi, chainId: chainId as never } as const;
        const allowance = await readContract(config, { ...token, functionName: "allowance", args: [account, call.address] });
        if (allowance < call.spends) {
          // Approve only what this step needs, never an unlimited amount.
          setStatus("Step 1 of 2: allow the payment");
          await confirm(await writeContract(config, { ...token, functionName: "approve", args: [call.address, call.spends] }));
          setStatus("Step 2 of 2: confirm");
        }
      }
      setStatus((current) => current ?? "Confirm in your wallet");
      const { spends: _, ...contract } = call;
      // The simulation catches errors before the member pays a fee for a failing transaction.
      const { request } = await simulateContract(config, { ...contract, account, chainId } as never);
      const hash = await writeContract(config, request as never);
      setStatus("Waiting for the network");
      const receipt = await confirm(hash);
      await queryClient.invalidateQueries();
      return receipt;
    } catch (e) {
      setError(errorMessage(e));
      return null;
    } finally {
      setStatus(null);
    }
  }

  return { run, status, error, busy: status !== null };
}
