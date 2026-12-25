import { useEffect, useState } from "react";
import type { Address } from "viem";
import { useConnection, useReadContract } from "wagmi";
import { ConnectButton } from "../components/Header";
import { Wheel } from "../components/Wheel";
import { committeeFactoryAbi } from "../contracts/abi";
import { State, stateLabel, useCommittee } from "../lib/committee";
import { useDeployment } from "../lib/deployment";
import { rupees } from "../lib/format";

const PAGE = 50n;

export function Home() {
  const { address } = useConnection();
  const { deployment, chainId } = useDeployment();

  if (!deployment) {
    return (
      <section className="wrap page intro">
        <h1>The contracts are not on this network yet</h1>
        <p>Deploy them once with your own wallet, and the app is ready to use.</p>
        <a className="button" href="#/deploy">
          Deploy the contracts
        </a>
      </section>
    );
  }
  if (!address) return <Welcome example={deployment.example} />;
  return <MyCommittees account={address} factory={deployment.factory} chainId={chainId} />;
}

const demoSeats = 6;

/** Moves the pot from seat to seat, unless the visitor prefers less motion. */
function useDemoTurn() {
  const [turn, setTurn] = useState(2);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setTurn((t) => (t + 1) % demoSeats), 2400);
    return () => clearInterval(timer);
  }, []);
  return turn;
}

function Welcome({ example }: { example?: Address }) {
  const turn = useDemoTurn();
  return (
    <>
      <section className="cover">
        <div className="wrap hero">
          <div>
            <h1>A savings committee with nobody holding the money</h1>
            <p>
              In a committee, everyone pays the same amount each month and one member takes the whole pot. It works until the
              organiser disappears, or someone takes an early turn and stops paying. Baari hands the money and the rules to a
              smart contract.
            </p>
            <div className="actions">
              <ConnectButton />
              {example && <a href={`#/c/${example}`}>See a running committee</a>}
            </div>
          </div>
          <Wheel
            seats={Array.from({ length: demoSeats }, (_, i) => ({ label: String(i + 1) }))}
            turn={turn}
            title="Rs 30,000"
            caption={`goes to turn ${turn + 1}`}
          />
        </div>
      </section>
      <div className="wrap">
        <dl className="rules">
          <div>
            <dt>The contract keeps the money</dt>
            <dd>No organiser, no owner and no admin key. Money only leaves by the rules everyone joined under.</dd>
          </div>
          <div>
            <dt>Turns are drawn by lot</dt>
            <dd>The order comes from the hash of a block that does not exist yet when the last member joins.</dd>
          </div>
          <div>
            <dt>A deposit covers missed payments</dt>
            <dd>
              A missed payment comes out of the member’s deposit, then out of their own pot. The largest possible loss is
              shown before a committee is created.
            </dd>
          </div>
        </dl>
      </div>
    </>
  );
}

function MyCommittees({ account, factory, chainId }: { account: Address; factory: Address; chainId: number }) {
  const { data, isPending, isError } = useReadContract({
    address: factory,
    abi: committeeFactoryAbi,
    functionName: "committeesOf",
    args: [account, 0n, PAGE],
    chainId: chainId as never,
    query: { refetchInterval: 10_000 },
  });

  return (
    <section className="wrap page">
      <div className="title-row">
        <h1>Your committees</h1>
        <a className="button" href="#/new">
          Start a committee
        </a>
      </div>
      {isPending && <p>Loading your committees…</p>}
      {isError && (
        <p className="error" role="alert">
          The network did not answer. This page keeps trying.
        </p>
      )}
      {data?.length === 0 && (
        <p>You are not in a committee yet. Start one, or share your address with a group so they can invite you.</p>
      )}
      <ul className="committees">
        {data?.map((committee) => (
          <CommitteeRow key={committee} address={committee} account={account} />
        ))}
      </ul>
    </section>
  );
}

function CommitteeRow({ address, account }: { address: Address; account: Address }) {
  const { committee } = useCommittee(address);
  if (!committee) return <li className="loading">Loading…</li>;
  const { summary, members } = committee;
  const me = members.find((m) => m.account === account);
  const invited = summary.state === State.Joining && !me?.joined;
  const started = summary.state === State.Active || summary.state === State.Completed;
  return (
    <li>
      <a href={`#/c/${address}`}>
        <Wheel
          size="small"
          seats={members.map((m) => ({ label: "", done: !started && m.joined }))}
          turn={started ? Number(summary.currentRound) : undefined}
          title=""
          caption=""
        />
        <strong>{summary.name}</strong>
        <span>
          {rupees(summary.contribution)} per round, {members.length} members
        </span>
        <span className={invited ? "tag attention" : "tag"}>
          {invited ? "You are invited" : stateLabel(summary.state, summary.currentRound, members.length)}
        </span>
      </a>
    </li>
  );
}
