"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Address } from "viem";
import FirmPicker from "@/components/FirmPicker";
import { Choice, NeedMe, PageHead } from "@/components/Page";
import Sealed from "@/components/Sealed";
import { dateOf, money, same, sym, toUnits } from "@/lib/format";
import { useNet } from "@/lib/net";

const day = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10);

export default function NewInvoice() {
  const { me, engine, run, refresh, remember, nameOf, snap, clearing } = useNet();
  const router = useRouter();
  const [debtor, setDebtor] = useState<Address | null>(null);
  const [amount, setAmount] = useState("");
  const [due, setDue] = useState(() => day((snap.now || Math.floor(Date.now() / 1000)) + 30 * 86400));
  const [clears, setClears] = useState<boolean | null>(null); // null: as the firm chose for all its invoices
  const [fresh, setFresh] = useState(false);
  const [sealing, setSealing] = useState(false);
  const loops = clears ?? clearing;
  const traded = Boolean(debtor && snap.invoices.some((i) => i.mine && !i.poolId && (same(i.creditor, debtor) || same(i.debtor, debtor))));

  let units: bigint | null = null;
  let amountErr = "";
  try {
    units = amount ? toUnits(amount) : null;
    if (units !== null && units <= 0n) amountErr = "Enter an amount above zero.";
    if (units !== null && units >= 2n ** 64n) amountErr = "That amount is too large.";
  } catch {
    amountErr = "Enter a number, like 4000000.";
  }
  const dueUnix = Math.floor(new Date(due + "T12:00:00Z").getTime() / 1000);
  const ok = Boolean(me && debtor && units && !amountErr && dueUnix);

  const send = async () => {
    if (!ok || !me || !engine || !debtor || !units) return;
    setSealing(true);
    const made = await run(`Billing ${nameOf(debtor)}`, (step) => engine.issue(me, debtor, units!, dueUnix, { clears: loops, fresh: fresh && traded }, step));
    setSealing(false);
    if (made) {
      remember({ amounts: { [made.id]: { original: units, outstanding: units, handle: made.handle } } });
      await refresh();
      router.push(`/invoice/${made.id}`);
    }
  };

  return (
    <>
      <PageHead
        title="Bill a firm"
        lede="The amount is encrypted in your browser before it is sent, and nobody can see who bills whom. The other firm then accepts or rejects the invoice."
      />
      <NeedMe why="bill a firm">
        <div className="grid-2">
          <div className="panel">
            <FirmPicker label="Who owes you?" value={debtor} onChange={setDebtor} />
            <label className="field">
              <span>Amount in {sym}</span>
              <input className="input big" inputMode="decimal" placeholder="e.g. 4,000,000" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={Boolean(amountErr)} />
              {amountErr && <span className="err">{amountErr}</span>}
            </label>
            <label className="field">
              <span>Due date (public)</span>
              <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
            <Choice on={loops} set={setClears} title="Let loops go through it">
              It can be cleared against other debts, once {debtor ? nameOf(debtor) : "the other firm"} allows it too.
            </Choice>
            {traded && (
              <Choice on={fresh} set={setFresh} title="Use new wallets for this one">
                Your invoices with {nameOf(debtor!)} share a pair of wallets, so a stranger can see that they belong together, but not whose they are.
                New wallets break that link.
              </Choice>
            )}
            <div className="row">
              <button className="btn red" onClick={send} disabled={!ok || sealing}>
                {sealing ? "Sending…" : "Send invoice"}
              </button>
              {!ok && <span className="small muted">{!debtor ? "Choose who owes you." : !units || amountErr ? "Enter the amount." : "Choose a due date."}</span>}
            </div>
          </div>
          <div className="panel tag-card" aria-live="polite">
            <h3>What everyone else will see</h3>
            <dl className="facts">
              <div>
                <dt>From</dt>
                <dd>A wallet, not your name</dd>
              </div>
              <div>
                <dt>To</dt>
                <dd>A wallet, not {debtor ? nameOf(debtor) : "the other firm"}</dd>
              </div>
              <div>
                <dt>Due</dt>
                <dd>{dueUnix ? dateOf(dueUnix) : "—"}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>Proposed</dd>
              </div>
            </dl>
            <Sealed value={null} size="big" />
            <div className="group">
              <div className="muted small">Only you and {debtor ? nameOf(debtor) : "the other firm"} see this</div>
              <span className="mono" style={{ fontSize: "clamp(1.6rem,4vw,2.4rem)", letterSpacing: "-0.03em" }}>
                {units && !amountErr ? money(units) : "—"}
              </span>
            </div>
          </div>
        </div>
      </NeedMe>
    </>
  );
}
