"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Address } from "viem";
import FirmPicker from "@/components/FirmPicker";
import { NeedMe, PageHead } from "@/components/Page";
import PressSeal from "@/components/PressSeal";
import Sealed from "@/components/Sealed";
import { money, sym, toUnits } from "@/lib/format";
import { useNet } from "@/lib/net";

const day = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10);

export default function NewInvoice() {
  const { me, engine, run, refresh, remember, nameOf, snap } = useNet();
  const router = useRouter();
  const [debtor, setDebtor] = useState<Address | null>(null);
  const [amount, setAmount] = useState("");
  const [due, setDue] = useState(() => day((snap.now || Math.floor(Date.now() / 1000)) + 30 * 86400));
  const [sealing, setSealing] = useState(false);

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
    const made = await run(`Billing ${nameOf(debtor)}`, (step) => engine.issue(me, debtor, units!, dueUnix, step));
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
        kicker="Ledger · new invoice"
        title={
          <>
            Bill a firm. <em>Only the two of you</em> will read it.
          </>
        }
        lede="The amount is encrypted in your browser before it leaves. The other firm accepts or rejects it. Once accepted, it can be paid or cleared in a loop."
      />
      <NeedMe why="bill a firm">
        <div className="grid-2" style={{ alignItems: "start" }}>
          <div className="panel hem" style={{ display: "grid", gap: 20 }}>
            <FirmPicker label="Who owes you?" value={debtor} onChange={setDebtor} />
            <label className="field">
              <span>Amount in {sym}</span>
              <input className="input big" inputMode="decimal" placeholder="4,000,000" value={amount} onChange={(e) => setAmount(e.target.value)} />
              {amountErr && <span className="err">{amountErr}</span>}
            </label>
            <label className="field">
              <span>Due date (public)</span>
              <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
            <div className="row">
              <PressSeal onSeal={send} disabled={!ok || sealing}>
                {sealing ? "Sealing…" : "Hold to seal and send"}
              </PressSeal>
            </div>
          </div>
          <div className="tag-card" aria-live="polite">
            <span className="kicker">What the chain will hold</span>
            <dl>
              <div>
                <dt>From</dt>
                <dd>{me ? nameOf(me) : "you"}</dd>
              </div>
              <div>
                <dt>To</dt>
                <dd>{debtor ? nameOf(debtor) : "choose a firm"}</dd>
              </div>
              <div>
                <dt>Due</dt>
                <dd>{due}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>Proposed</dd>
              </div>
            </dl>
            <div>
              <div className="muted small" style={{ marginBottom: 6 }}>
                Amount, as everyone else sees it
              </div>
              <Sealed value={null} size="big" />
            </div>
            <div>
              <div className="muted small" style={{ marginBottom: 6 }}>
                Amount, as you and {debtor ? nameOf(debtor) : "they"} see it
              </div>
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
