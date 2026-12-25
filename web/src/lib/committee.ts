import type { Address } from "viem";
import { useBlock, useReadContracts } from "wagmi";
import { committeeAbi } from "../contracts/abi";
import { useDeployment } from "./deployment";

export enum State {
  Joining,
  Drawing,
  Active,
  Completed,
  Cancelled,
}

export enum Payment {
  Pending,
  Paid,
  Deducted,
  Owed,
  Settled,
}

export function useCommittee(address: Address) {
  const { chainId } = useDeployment();
  const contract = { address, abi: committeeAbi, chainId: chainId as never } as const;
  const { data, isPending, isError } = useReadContracts({
    allowFailure: false,
    contracts: [
      { ...contract, functionName: "summary" },
      { ...contract, functionName: "memberViews" },
      { ...contract, functionName: "ledger" },
    ],
    query: { refetchInterval: 5_000 },
  });
  return { committee: data && { summary: data[0], members: data[1], ledger: data[2] }, isPending, isError };
}

export type CommitteeData = NonNullable<ReturnType<typeof useCommittee>["committee"]>;

/** The chain's own clock. Deadlines are checked against it, not against the visitor's computer. */
export function useChainClock() {
  const { chainId } = useDeployment();
  const { data } = useBlock({ chainId: chainId as never, query: { refetchInterval: 5_000 } });
  return data && { now: data.timestamp, block: data.number };
}

export function stateLabel(state: State, currentRound: bigint, members: number) {
  switch (state) {
    case State.Joining:
      return "Waiting for members";
    case State.Drawing:
      return "Ready for the draw";
    case State.Active:
      return `Round ${currentRound + 1n} of ${members}`;
    case State.Completed:
      return "Completed";
    case State.Cancelled:
      return "Cancelled";
  }
}
