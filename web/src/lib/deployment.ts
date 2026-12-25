import { useChainId, useConnection } from "wagmi";
import { deployments } from "../contracts/deployments";
import { config } from "../wagmi";

/** The contracts on the connected chain. A wallet on an unsupported chain counts as the default chain. */
export function useDeployment() {
  const appChain = useChainId();
  const { chainId: walletChain, isConnected } = useConnection();
  const wrongNetwork = isConnected && !config.chains.some((chain) => chain.id === walletChain);
  return { chainId: appChain, deployment: deployments[appChain], wrongNetwork };
}
