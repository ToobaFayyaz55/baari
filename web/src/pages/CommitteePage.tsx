import type { Address } from "viem";
import { useConnection } from "wagmi";
import { Avatar } from "../components/Avatar";
import { Wheel } from "../components/Wheel";
import { committeeAbi } from "../contracts/abi";
import { Payment, State, stateLabel, useChainClock, useCommittee, type CommitteeData } from "../lib/committee";
import { date, duration, rupees, shortAddress } from "../lib/format";
import { useTransaction } from "../lib/useTransaction";

export function CommitteePage({ address }: { address: Address }) {
  const { committee, isPending, isError } = useCommittee(address);
  const { address: account } = useConnection();

  if (isPending) return <p className="wrap page">Loading the committee…</p>;
  if (!committee) {
    return (
      <div className="wrap page">
        <p className="error" role="alert">
          {isError ? "There is no committee at this address on this network." : "The committee could not be loaded."}
        </p>
      </div>
    );
  }

  const { summary, members, ledger } = committee;
  const started = summary.state === State.Active || summary.state === State.Completed;
  const round = Number(summary.currentRound);
  const count = BigInt(members.length);
  return (
    <article>
      <section className="cover">
        <div className="wrap hero committee">
          <div>
            <p className="state" data-testid="state">
              {stateLabel(summary.state, summary.currentRound, members.length)}
            </p>
            <h1>{summary.name}</h1>
            <dl className="terms">
              <div>
                <dt>Each member pays</dt>
                <dd>{rupees(summary.contribution)}</dd>
              </div>
              <div>
                <dt>Pot</dt>
                <dd>{rupees(summary.contribution * count)}</dd>
              </div>
              <div>
                <dt>Round length</dt>
                <dd>{duration(Number(summary.roundDuration))}</dd>
              </div>
              <div>
                <dt>Security deposit</dt>
                <dd>{rupees(summary.securityDeposit)}</dd>
              </div>
            </dl>
          </div>
          <Wheel
            seats={members.map((member, i) => ({
              label: started ? String(i + 1) : "",
              done: started ? round < members.length && ledger[round][i] === Payment.Paid : member.joined,
            }))}
            turn={started ? round : undefined}
            title={rupees(summary.contribution * count)}
            caption={summary.state === State.Active ? `goes to turn ${round + 1}` : "each round"}
          />
        </div>
      </section>
      <div className="wrap below-cover">
        <NextStep address={address} committee={committee} account={account} />
        <Register committee={committee} account={account} />
      </div>
    </article>
  );
}

function NextStep({ address, committee, account }: { address: Address; committee: CommitteeData; account?: Address }) {
  const clock = useChainClock();
  const { run, status, error, busy } = useTransaction();
  const { summary, members, ledger } = committee;
  const index = members.findIndex((m) => m.account === account);
  const me = members[index];
  const round = Number(summary.currentRound);
  const now = clock?.now ?? 0n;

  const call = (functionName: string, options: { spends?: bigint; args?: readonly unknown[] } = {}) =>
    run({ address, abi: committeeAbi, functionName, ...options });

  let message = "";
  const buttons: { label: string; onClick: () => void; primary?: boolean }[] = [];

  if (summary.state === State.Joining) {
    const missing = members.filter((m) => !m.joined).length;
    const waiting = `${missing} of ${members.length} members still have to join.`;
    if (now > summary.joinDeadline) {
      message = "Not everyone joined in time. Cancel the committee so members can take their deposits back.";
      if (account) buttons.push({ label: "Cancel and refund deposits", onClick: () => call("cancel"), primary: true });
    } else if (me && !me.joined) {
      message = `You are invited. Joining locks a deposit of ${rupees(summary.securityDeposit)}, which you get back at the end if you pay every round. ${waiting}`;
      buttons.push({
        label: `Join and lock ${rupees(summary.securityDeposit)}`,
        onClick: () => call("join", { spends: summary.securityDeposit }),
        primary: true,
      });
    } else {
      message = `${waiting} Joining closes on ${date(summary.joinDeadline)}.`;
    }
  }

  if (summary.state === State.Drawing) {
    const ready = clock && clock.block > summary.drawBlock;
    message = ready
      ? "Everyone has joined. Draw the turns to start the first round."
      : "Everyone has joined. The draw opens in about half a minute, when its block exists.";
    if (ready && account) buttons.push({ label: "Draw the turns", onClick: () => call("draw"), primary: true });
  }

  if (summary.state === State.Active) {
    const recipient = members[round];
    const unpaid = ledger[round].filter((p) => p === Payment.Pending).length;
    const late = now > summary.roundDeadline;
    const mine = recipient === me;
    message = `${mine ? "This round’s pot goes to you" : `This round’s pot goes to ${shortAddress(recipient.account)}`}. `;
    if (unpaid === 0) message += "Everyone has paid.";
    else if (late)
      message += `The deadline has passed and ${unpaid} ${unpaid === 1 ? "payment is" : "payments are"} missing.`;
    else
      message += `${unpaid} ${unpaid === 1 ? "payment is" : "payments are"} missing, due in ${duration(Number(summary.roundDeadline - now))}.`;

    if (me && ledger[round][index] === Payment.Pending) {
      buttons.push({
        label: `Pay ${rupees(summary.contribution)}`,
        onClick: () => call("pay", { spends: summary.contribution }),
        primary: true,
      });
    }
    if (account && (unpaid === 0 || late)) {
      buttons.push({ label: "Close the round", onClick: () => call("closeRound"), primary: unpaid === 0 });
    }
  }

  if (summary.state === State.Completed) message = "Every member has had a turn. Deposits have been released.";
  if (summary.state === State.Cancelled)
    message = "This committee was cancelled before it started. Deposits have been released.";

  if (me && me.debt > 0n) {
    buttons.push({
      label: `Settle debt of ${rupees(me.debt)}`,
      onClick: () => call("settle", { args: [me.debt], spends: me.debt }),
    });
  }
  if (me && me.claimable > 0n) {
    buttons.push({
      label: `Withdraw ${rupees(me.claimable)}`,
      onClick: () => call("withdraw"),
      primary: buttons.length === 0,
    });
  }

  return (
    <section className="next-step" aria-label="Next step">
      <p>{message}</p>
      {me && me.debt > 0n && (
        <p>You owe {rupees(me.debt)} to members whose pot came up short. It is also taken from any money you withdraw.</p>
      )}
      {busy ? (
        <p className="busy" role="status">
          {status}…
        </p>
      ) : (
        buttons.length > 0 && (
          <div className="actions">
            {buttons.map((b) => (
              <button key={b.label} className={b.primary ? "button" : "button quiet"} onClick={b.onClick}>
                {b.label}
              </button>
            ))}
          </div>
        )
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

const marks: Record<Payment, { symbol: string; label: string; className: string }> = {
  [Payment.Pending]: { symbol: "·", label: "Not paid yet", className: "pending" },
  [Payment.Paid]: { symbol: "✓", label: "Paid", className: "paid" },
  [Payment.Deducted]: { symbol: "D", label: "Missed, taken from the member’s own money", className: "deducted" },
  [Payment.Owed]: { symbol: "!", label: "Missed and still owed", className: "owed" },
  [Payment.Settled]: { symbol: "✓", label: "Missed, repaid later", className: "settled" },
};

function Register({ committee, account }: { committee: CommitteeData; account?: Address }) {
  const { summary, members, ledger } = committee;
  const drawn = summary.state === State.Active || summary.state === State.Completed;
  const round = Number(summary.currentRound);
  const used = new Set(ledger.flat());

  return (
    <section>
      <div className="register-scroll" tabIndex={0} role="region" aria-label="Register">
        <table className="register">
          <thead>
            <tr>
              <th scope="col">{drawn ? "Turn" : "No."}</th>
              <th scope="col" className="who">
                Member
              </th>
              {drawn ? (
                members.map((_, r) => (
                  <th
                    scope="col"
                    key={r}
                    className={r === round ? "round now" : "round"}
                    aria-current={r === round ? "true" : undefined}
                  >
                    <span className="sr">Round </span>
                    {r + 1}
                  </th>
                ))
              ) : (
                <th scope="col">Joined</th>
              )}
              <th scope="col" className="money">
                Deposit
              </th>
              <th scope="col" className="money">
                To withdraw
              </th>
            </tr>
          </thead>
          <tbody>
            {members.map((member, i) => (
              <tr key={member.account} className={member.account === account ? "me" : undefined}>
                <td className="turn">{i + 1}</td>
                <th scope="row" className="who" title={member.account}>
                  <Avatar address={member.account} />
                  {shortAddress(member.account)}
                  {member.account === account && <em> you</em>}
                </th>
                {drawn ? (
                  members.map((_, r) => {
                    const mark = marks[ledger[r][i] as Payment];
                    const future = r > round;
                    return (
                      <td key={r} className={`round ${r === round ? "now" : ""}`}>
                        <span className={`mark ${future ? "future" : mark.className} ${r === i ? "pot" : ""}`}>
                          <span aria-hidden="true">{future ? "" : mark.symbol}</span>
                          <span className="sr">
                            {future ? "Not started" : mark.label}
                            {r === i && ", receives this pot"}
                          </span>
                        </span>
                      </td>
                    );
                  })
                ) : (
                  <td>{member.joined ? "Yes" : "Not yet"}</td>
                )}
                <td className="money">{rupees(member.security)}</td>
                <td className="money">
                  {member.claimable > 0n ? rupees(member.claimable) : ""}
                  {member.debt > 0n && <span className="debt">owes {rupees(member.debt)}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {drawn && (
        <ul className="legend" aria-hidden="true">
          <li>
            <span className="mark future pot" /> Receives that round’s pot
          </li>
          {([Payment.Paid, Payment.Deducted, Payment.Owed, Payment.Settled] as const)
            .filter((p) => used.has(p))
            .map((p) => (
              <li key={p}>
                <span className={`mark ${marks[p].className}`}>{marks[p].symbol}</span> {marks[p].label}
              </li>
            ))}
        </ul>
      )}
    </section>
  );
}
