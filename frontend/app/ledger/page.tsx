"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import InvoiceStrip from "@/components/InvoiceStrip";
import Sealed from "@/components/Sealed";
import { NeedMe, PageHead } from "@/components/Page";
import { money } from "@/lib/format";
import { useNet } from "@/lib/net";
import { InvoiceStatus } from "@/lib/types";

const order = (s: number) => (s === InvoiceStatus.Proposed ? 0 : s === InvoiceStatus.Active ? 1 : 2);

export default function LedgerPage() {
  const { me, stage, snap, amounts, engine, run, remember, nameOf } = useNet();
  const [face, setFace] = useState<"recv" | "pay">("recv");

  const recv = useMemo(
    () => snap.invoices.filter((i) => i.mine === "creditor").sort((a, b) => order(a.status) - order(b.status) || a.dueDate - b.dueDate),
    [snap.invoices],
  );
  const pay = useMemo(
    () => snap.invoices.filter((i) => i.mine === "debtor").sort((a, b) => order(a.status) - order(b.status) || a.dueDate - b.dueDate),
    [snap.invoices],
  );
  const shared = snap.invoices.filter((i) => i.sharedBy);
  const mine = [...recv, ...pay];
  const sealedLeft = mine.filter((i) => !amounts[i.id]).length;
  const active = (l: typeof recv) => l.filter((i) => i.status === InvoiceStatus.Active);
  const sum = (l: typeof recv) => active(l).reduce<bigint | null>((t, i) => (t === null || !amounts[i.id] ? null : t + amounts[i.id].outstanding), 0n);
  const owed = sum(recv);
  const owing = sum(pay);
  const net = owed !== null && owing !== null ? owed - owing : null;
  const toAccept = pay.filter((i) => i.status === InvoiceStatus.Proposed);

  const unsealAll = () =>
    me &&
    engine &&
    run(`Decrypting ${mine.length} invoices`, async (step) => {
      const out = await engine.revealInvoices(me, mine.map((i) => i.id), step);
      remember({ amounts: out });
    });

  return (
    <>
      <PageHead
        title="Ledger"
        lede="What other firms owe you, and what you owe them. Nobody else can see who you trade with, or any amount."
        right={
          stage === "ready" && (
            <>
              <button className="btn ghost" onClick={unsealAll} disabled={!sealedLeft}>
                {sealedLeft ? "Show amounts" : "Amounts shown"}
              </button>
              <Link className="btn red" href="/invoice/new">
                Bill a firm
              </Link>
            </>
          )
        }
      />
      <NeedMe why="open your ledger">
        {toAccept.length > 0 && (
          <div className="panel" style={{ marginBottom: 20, display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
            <span>
              <b>{toAccept.length}</b> new {toAccept.length === 1 ? "invoice waits" : "invoices wait"} for you to accept or reject.
            </span>
            <Link className="btn small" href={`/invoice/${toAccept[0].id}`}>
              Review #{toAccept[0].id}
            </Link>
          </div>
        )}
        <dl className="totals">
          <div>
            <dt>Owed to you</dt>
            <dd>
              <Sealed value={owed} size="mid" />
            </dd>
          </div>
          <div>
            <dt>You owe</dt>
            <dd>
              <Sealed value={owing} size="mid" />
            </dd>
          </div>
          <div>
            <dt>Net position</dt>
            <dd>
              <Sealed value={net} size="mid" format={(v) => `${v >= 0n ? "+" : "−"}${money(v >= 0n ? v : -v)}`} />
            </dd>
          </div>
        </dl>
        <div className="janus-switch" role="group" aria-label="Which invoices">
          <button aria-pressed={face === "recv"} onClick={() => setFace("recv")}>
            Owed to you ({recv.length})
          </button>
          <button aria-pressed={face === "pay"} onClick={() => setFace("pay")}>
            You owe ({pay.length})
          </button>
        </div>
        <div className="janus" data-face={face}>
          <section className="janus-face recv" aria-label="Owed to you">
            <header>
              <h3>Owed to you</h3>
            </header>
            {recv.length ? recv.map((i) => <InvoiceStrip key={i.id} inv={i} side="recv" />) : <div className="empty">No firm owes you yet. Bill a firm to add an invoice.</div>}
          </section>
          <section className="janus-face pay" aria-label="You owe">
            <header>
              <h3>You owe</h3>
            </header>
            {pay.length ? pay.map((i) => <InvoiceStrip key={i.id} inv={i} side="pay" />) : <div className="empty">You do not owe any firm.</div>}
          </section>
        </div>
        {shared.length > 0 && (
          <div className="panel" style={{ marginTop: 20 }}>
            <h3>Shared with you</h3>
            <ul className="history">
              {shared.map((i) => (
                <li key={i.id}>
                  <Link className="linkish" href={`/invoice/${i.id}`}>
                    Invoice #{i.id}
                  </Link>
                  <span className="muted">by {nameOf(i.sharedBy)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </NeedMe>
    </>
  );
}
