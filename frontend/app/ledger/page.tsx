"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import InvoiceStrip from "@/components/InvoiceStrip";
import { NeedMe, PageHead } from "@/components/Page";
import { naira, same } from "@/lib/format";
import { useNet } from "@/lib/net";
import { InvoiceStatus } from "@/lib/types";

const order = (s: number) => (s === InvoiceStatus.Proposed ? 0 : s === InvoiceStatus.Active ? 1 : 2);

export default function LedgerPage() {
  const { me, snap, amounts, engine, run, remember, nameOf } = useNet();
  const [face, setFace] = useState<"recv" | "pay">("recv");

  const recv = useMemo(
    () => snap.invoices.filter((i) => same(i.creditor, me ?? "")).sort((a, b) => order(a.status) - order(b.status) || a.dueDate - b.dueDate),
    [snap.invoices, me],
  );
  const pay = useMemo(
    () => snap.invoices.filter((i) => same(i.debtor, me ?? "")).sort((a, b) => order(a.status) - order(b.status) || a.dueDate - b.dueDate),
    [snap.invoices, me],
  );
  const mine = [...recv, ...pay];
  const sealedLeft = mine.filter((i) => !amounts[i.id]).length;
  const active = (l: typeof recv) => l.filter((i) => i.status === InvoiceStatus.Active);
  const sum = (l: typeof recv) => active(l).reduce<bigint | null>((t, i) => (t === null || !amounts[i.id] ? null : t + amounts[i.id].outstanding), 0n);
  const owed = sum(recv);
  const owing = sum(pay);
  const net = owed !== null && owing !== null ? owed - owing : null;
  // the weight slides toward the heavier face: top = owed to you, bottom = you owe
  const tilt = net === null || owed === null || owing === null || owed + owing === 0n ? 50 : 50 - Number((net * 40n) / (owed + owing));
  const toAccept = pay.filter((i) => i.status === InvoiceStatus.Proposed);

  const unsealAll = () =>
    me &&
    engine &&
    run(`Unsealing ${mine.length} invoices for ${nameOf(me)}`, async (step) => {
      const out = await engine.revealInvoices(me, mine.map((i) => i.id), step);
      remember({ amounts: out });
    });

  return (
    <>
      <PageHead
        kicker="Ledger · Janus, who looks both ways"
        title={
          <>
            Two faces of <em>one book.</em>
          </>
        }
        lede="One face shows what other firms owe you, the other what you owe. Everyone can see that these invoices exist. Only you and the other firm can read the amounts."
        right={
          me && (
            <>
              <button className="btn ghost" onClick={unsealAll} disabled={!sealedLeft}>
                {sealedLeft ? `Unseal all ${sealedLeft}` : "All unsealed"}
              </button>
              <Link className="btn red" href="/invoice/new">
                Bill a firm
                <span className="stitch" />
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
              Look at #{toAccept[0].id}
            </Link>
          </div>
        )}
        <div className="janus-switch" role="group" aria-label="Which face">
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
              <span className="mono small muted">{owed === null ? "sealed" : naira(owed)}</span>
            </header>
            {recv.length ? recv.map((i) => <InvoiceStrip key={i.id} inv={i} side="recv" />) : <div className="empty">No firm owes you yet. Bill one.</div>}
          </section>
          <div className="janus-spine" aria-hidden="true">
            <span className="tiny muted">owed</span>
            <div className="beam">
              <span className="weight" style={{ top: `calc(${tilt}% - 11px)` }} />
            </div>
            <span className="tiny muted">owing</span>
            <div className="net">
              {net === null ? (
                <>
                  net
                  <br />
                  sealed
                </>
              ) : (
                <>
                  net
                  <br />
                  <b className="mono" style={{ color: net >= 0n ? "var(--moss)" : "var(--madder-hi)" }}>
                    {net >= 0n ? "+" : "−"}
                    {naira(net >= 0n ? net : -net, true)}
                  </b>
                </>
              )}
            </div>
          </div>
          <section className="janus-face pay" aria-label="You owe">
            <header>
              <h3>You owe</h3>
              <span className="mono small muted">{owing === null ? "sealed" : naira(owing)}</span>
            </header>
            {pay.length ? pay.map((i) => <InvoiceStrip key={i.id} inv={i} side="pay" />) : <div className="empty">You owe nobody on Netting.</div>}
          </section>
        </div>
      </NeedMe>
    </>
  );
}
