import { useState, type FormEvent } from "react";
import { getAddress, isAddress, parseEventLogs, type Address } from "viem";
import { useConnection } from "wagmi";
import { Wheel } from "../components/Wheel";
import { committeeFactoryAbi } from "../contracts/abi";
import { useDeployment } from "../lib/deployment";
import { parseRupees, rupees } from "../lib/format";
import { useTransaction } from "../lib/useTransaction";

const DAY = 86_400;
const roundLengths = [
  { label: "5 minutes, for a quick try", seconds: 300, join: DAY },
  { label: "1 week", seconds: 7 * DAY, join: 7 * DAY },
  { label: "2 weeks", seconds: 14 * DAY, join: 7 * DAY },
  { label: "30 days", seconds: 30 * DAY, join: 7 * DAY },
];

const MAX_MEMBERS = 12;

export function Create() {
  const { address: account } = useConnection();
  const { deployment } = useDeployment();
  const { run, status, error, busy } = useTransaction();
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("5,000");
  const [others, setOthers] = useState("");
  const [length, setLength] = useState(3);
  const [security, setSecurity] = useState(1);
  const [problem, setProblem] = useState<string | null>(null);

  if (!account || !deployment) return <p className="wrap page">Connect your wallet to start a committee.</p>;

  const entries = others.split(/[\s,]+/).filter(Boolean);
  const invalid = entries.filter((entry) => !isAddress(entry));
  const members = [...new Set([account, ...entries.filter((e): e is Address => isAddress(e)).map((e) => getAddress(e))])];
  const count = members.length;
  const contribution = parseRupees(amount);
  const securityRounds = Math.min(security, Math.max(count - 1, 1));
  const uncovered = Math.max(count - 1 - securityRounds, 0);

  function check() {
    if (!name.trim()) return "Give the committee a name.";
    if (new TextEncoder().encode(name.trim()).length > 60) return "Use a shorter name.";
    if (!contribution) return "Enter the contribution as an amount, such as 5,000.";
    if (invalid.length) return `This is not a valid address: ${invalid[0]}`;
    if (count < 2) return "Add at least one more member.";
    if (count > MAX_MEMBERS) return `A committee can have at most ${MAX_MEMBERS} members, including you.`;
    return null;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = check();
    setProblem(found);
    if (found || !contribution) return;
    const receipt = await run({
      address: deployment!.factory,
      abi: committeeFactoryAbi,
      functionName: "create",
      args: [
        {
          name: name.trim(),
          contribution,
          securityRounds: BigInt(securityRounds),
          roundDuration: BigInt(roundLengths[length].seconds),
          joinPeriod: BigInt(roundLengths[length].join),
        },
        members,
      ],
    });
    const [created] = receipt
      ? parseEventLogs({ abi: committeeFactoryAbi, eventName: "CommitteeCreated", logs: receipt.logs })
      : [];
    if (created) window.location.hash = `#/c/${created.args.committee}`;
  }

  return (
    <form className="wrap page create" onSubmit={submit} noValidate>
      <h1>Start a committee</h1>
      <div className="create-form">
        <div className="fields">
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Hostel friends" maxLength={60} />
          </label>
          <label>
            Contribution per round, in rupees
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
          </label>
          <label>
            Length of a round
            <select value={length} onChange={(e) => setLength(Number(e.target.value))}>
              {roundLengths.map((option, i) => (
                <option key={option.label} value={i}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Wallet addresses of the other members, one per line
            <textarea
              rows={4}
              value={others}
              onChange={(e) => setOthers(e.target.value)}
              placeholder="0x…"
              spellCheck={false}
            />
          </label>
          <label>
            Security deposit: {securityRounds} {securityRounds === 1 ? "contribution" : "contributions"}
            <input
              type="range"
              min={1}
              max={Math.max(count - 1, 1)}
              value={securityRounds}
              disabled={count < 3}
              onChange={(e) => setSecurity(Number(e.target.value))}
            />
          </label>
        </div>
      </div>
      <aside className="preview">
        <Wheel
          seats={Array.from({ length: Math.min(Math.max(count, 2), MAX_MEMBERS) }, (_, i) => ({ label: String(i + 1) }))}
          title={contribution ? rupees(contribution * BigInt(Math.max(count, 2))) : "Rs 0"}
          caption="each round"
        />
        {contribution && count >= 2 ? (
          <dl className="terms" aria-live="polite">
            <div>
              <dt>Members, with you</dt>
              <dd>{count}</dd>
            </div>
            <div>
              <dt>Deposit each member locks</dt>
              <dd>{rupees(contribution * BigInt(securityRounds))}</dd>
            </div>
            <div>
              <dt>Most the group can lose if one member quits</dt>
              <dd>{uncovered === 0 ? "Nothing" : rupees(contribution * BigInt(uncovered))}</dd>
            </div>
          </dl>
        ) : (
          <p>Add at least one more member to see the terms.</p>
        )}
      </aside>
      <div className="create-submit">
        <p className="hint">These terms cannot be changed later. Members agree to them by joining.</p>
        <button className="button" disabled={busy}>
          {status ?? "Create committee"}
        </button>
        {(problem ?? error) && (
          <p className="error" role="alert">
            {problem ?? error}
          </p>
        )}
      </div>
    </form>
  );
}
