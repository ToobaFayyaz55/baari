import { useState } from "react";
import type { Abi, Address, Hex } from "viem";
import { useBalance, useConfig, useConnection } from "wagmi";
import { deployContract, waitForTransactionReceipt } from "wagmi/actions";
import { ConnectButton, SwitchNetworkButton } from "../components/Header";
import { committeeFactoryAbi, testRupeeAbi } from "../contracts/abi";
import { useDeployment } from "../lib/deployment";
import { errorMessage } from "../lib/errors";

/**
 * Deploys the contracts from the browser. The wallet signs, so no private key is ever typed into a file.
 */
export function Deploy() {
  const config = useConfig();
  const { address, isConnected } = useConnection();
  const { chainId, wrongNetwork } = useDeployment();
  const { data: balance } = useBalance({ address, chainId: chainId as never, query: { refetchInterval: 5_000 } });
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState<Address | null>(null);
  const [factory, setFactory] = useState<Address | null>(null);

  async function deploy(abi: Abi, bytecode: string, args: readonly unknown[] = []) {
    const hash = await deployContract(config, { abi, bytecode: bytecode as Hex, args, chainId: chainId as never });
    const receipt = await waitForTransactionReceipt(config, { hash, chainId: chainId as never });
    if (receipt.status !== "success" || !receipt.contractAddress) throw new Error("The deployment failed. Try again.");
    return receipt.contractAddress;
  }

  async function start() {
    setError(null);
    try {
      const { testRupeeBytecode, committeeFactoryBytecode } = await import("../contracts/bytecode");
      let tokenAddress = token; // after a failure, continue where it stopped
      if (!tokenAddress) {
        setStatus("1 of 2: deploying the test rupee token");
        tokenAddress = await deploy(testRupeeAbi as unknown as Abi, testRupeeBytecode);
        setToken(tokenAddress);
      }
      setStatus("2 of 2: deploying the committee factory");
      setFactory(await deploy(committeeFactoryAbi as unknown as Abi, committeeFactoryBytecode, [tokenAddress]));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setStatus(null);
    }
  }

  const lines = `${chainId}: {\n  token: "${token}",\n  factory: "${factory}",\n},`;

  return (
    <section className="wrap page intro">
      <h1>Deploy the contracts</h1>
      <p>Your wallet will ask you to confirm two transactions. Use a wallet that only holds test money.</p>
      {!isConnected ? (
        <ConnectButton />
      ) : wrongNetwork ? (
        <SwitchNetworkButton />
      ) : factory ? (
        <>
          <p>
            Both contracts are deployed. Copy these lines into <code>web/src/contracts/deployments.ts</code>.
          </p>
          <pre data-testid="addresses">{lines}</pre>
          <button className="button" onClick={() => navigator.clipboard.writeText(lines).then(() => setCopied(true))}>
            {copied ? "Copied" : "Copy the addresses"}
          </button>
        </>
      ) : balance?.value === 0n ? (
        <p>This account has no test ETH yet, so it cannot pay the network fee. Get some from a faucet first. This page notices when it arrives.</p>
      ) : (
        <button className="button" disabled={status !== null} onClick={start}>
          {status ?? "Deploy both contracts"}
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
