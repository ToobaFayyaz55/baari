import { erc20Abi } from "viem";
import { useConnect, useConnection, useDisconnect, useReadContract, useSwitchChain } from "wagmi";
import { Avatar } from "./Avatar";
import { testRupeeAbi } from "../contracts/abi";
import { useDeployment } from "../lib/deployment";
import { errorMessage } from "../lib/errors";
import { rupees, shortAddress } from "../lib/format";
import { useTransaction } from "../lib/useTransaction";
import { config } from "../wagmi";

export function ConnectButton() {
  const {
    mutate: connect,
    error,
    isPending,
    connectors,
  } = useConnect() as ReturnType<typeof useConnect> & {
    connectors?: typeof config.connectors;
  };
  const wallet = (connectors ?? config.connectors).find((c) => c.type === "injected");
  const hasWallet = typeof window !== "undefined" && "ethereum" in window;

  if (!hasWallet) {
    return (
      <a className="button" href="https://metamask.io/download/" target="_blank" rel="noreferrer">
        Install MetaMask
      </a>
    );
  }
  return (
    <>
      <button className="button" disabled={isPending} onClick={() => wallet && connect({ connector: wallet })}>
        {isPending ? "Check your wallet" : "Connect wallet"}
      </button>
      {error && (
        <p className="error" role="alert">
          {errorMessage(error)}
        </p>
      )}
    </>
  );
}

export function SwitchNetworkButton() {
  const { mutate: switchChain } = useSwitchChain();
  const [chain] = config.chains;
  return (
    <button className="button" onClick={() => switchChain({ chainId: chain.id })}>
      Switch to {chain.name}
    </button>
  );
}

export function Header() {
  const { address, isConnected } = useConnection();
  const { mutate: disconnect } = useDisconnect();
  const { deployment, wrongNetwork, chainId } = useDeployment();
  const { run, busy, error } = useTransaction();
  const { data: balance } = useReadContract({
    address: deployment?.token,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address && [address],
    chainId: chainId as never,
    query: { enabled: Boolean(address && deployment), refetchInterval: 5_000 },
  });

  return (
    <header>
      <a className="wordmark" href="#/">
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <circle cx="16" cy="17" r="10.5" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="8.2 2.8" />
          <circle cx="16" cy="6.5" r="5" fill="#ffd34d" />
        </svg>
        Baari
      </a>
      <div className="account">
        {!isConnected || !address ? (
          <ConnectButton />
        ) : wrongNetwork ? (
          <SwitchNetworkButton />
        ) : (
          <>
            {balance !== undefined && (
              <span className="balance" data-testid="balance">
                {rupees(balance)}
              </span>
            )}
            {deployment && (
              <button
                className="link"
                disabled={busy}
                onClick={() => run({ address: deployment.token, abi: testRupeeAbi, functionName: "claim" })}
              >
                {busy ? "Getting test rupees" : "Get test rupees"}
              </button>
            )}
            <span className="address" title={address}>
              <Avatar address={address} />
              {shortAddress(address)}
            </span>
            <button className="link" onClick={() => disconnect({})}>
              Disconnect
            </button>
          </>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </header>
  );
}
