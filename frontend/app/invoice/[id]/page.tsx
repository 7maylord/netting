"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { isAddress, type Address } from "viem";
import { Who } from "@/components/Bead";
import { NeedMe, PageHead } from "@/components/Page";
import Sealed from "@/components/Sealed";
import { dateOf, relDays, same, short } from "@/lib/format";
import { useNet } from "@/lib/net";
import { InvoiceStatus, STATUS_NAME } from "@/lib/types";

export default function InvoicePage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const { me, snap, amounts, engine, run, remember, refresh, nameOf } = useNet();
  const [viewer, setViewer] = useState("");
  const inv = snap.invoices.find((i) => i.id === id);
  const a = amounts[id];

  if (!inv) {
    return (
      <>
        <PageHead kicker="Ledger · invoice" title={<>Invoice #{Number.isFinite(id) ? id : "?"}</>} />
        <NeedMe why="see invoices">
          <div className="empty">
            There is no invoice #{params.id}. <Link href="/ledger">Back to your ledger</Link>
          </div>
        </NeedMe>
      </>
    );
  }

  const isCreditor = same(inv.creditor, me ?? "");
  const isDebtor = same(inv.debtor, me ?? "");
  const isViewer = inv.viewers.some((v) => same(v, me ?? ""));
  const party = isCreditor || isDebtor;
  const st = STATUS_NAME[inv.status];
  const loops = snap.cycles.filter((c) => c.ids.includes(id));

  const act = (label: string, fn: (step: (s: string) => void) => Promise<unknown>) =>
    run(label, async (step) => {
      await fn(step);
      await refresh();
    });

  const unseal = () =>
    me &&
    engine &&
    run(`Unsealing invoice #${id}`, async (step) => {
      const out = await engine.revealInvoices(me, [id], step);
      remember({ amounts: out });
    });

  const paid = a ? a.original - a.outstanding : null;

  return (
    <>
      <PageHead
        kicker={`Ledger · invoice #${id}`}
        title={
          <>
            {nameOf(inv.debtor)} owes <em>{nameOf(inv.creditor)}</em>
          </>
        }
      />
      <NeedMe why="see this invoice">
        <div className="grid-2" style={{ alignItems: "start" }}>
          <article className="tag-card rise">
            <span className="kicker">
              Invoice #{id} · <span className={`pill ${st.toLowerCase()}`}>{st}</span>
            </span>
            <div className="parties">
              <Who address={inv.debtor} sub="owes" />
              <svg viewBox="0 0 120 40" aria-hidden="true" style={{ width: "100%" }}>
                <path d="M4 20 C40 2, 80 38, 112 20" fill="none" stroke="#D2452E" strokeWidth={a ? 2 + Number((a.outstanding * 6n) / (a.original || 1n)) : 4} strokeLinecap="round" />
                <path d="M106 14 L116 20 L106 26" fill="none" stroke="#D2452E" strokeWidth="2.5" strokeLinecap="round" />
              </svg>
              <Who address={inv.creditor} sub="is owed" />
            </div>
            <div className="figures">
              <div>
                <div className="muted small">Still owed</div>
                <Sealed value={a?.outstanding} size="big" />
              </div>
              <div>
                <div className="muted small">Billed</div>
                <Sealed value={a?.original} size="mid" />
                {paid !== null && paid > 0n && (
                  <div className="small muted" style={{ marginTop: 6 }}>
                    Down by <Sealed value={paid} /> through payments and clearing
                  </div>
                )}
              </div>
            </div>
            <dl>
              <div>
                <dt>Due</dt>
                <dd>
                  {dateOf(inv.dueDate)} <span className="muted">({relDays(inv.dueDate, snap.now)})</span>
                </dd>
              </div>
              <div>
                <dt>Source</dt>
                <dd>{inv.poolId ? <Link href={`/market/${inv.poolId}`}>Group buy #{inv.poolId}</Link> : "Billed directly"}</dd>
              </div>
              <div>
                <dt>Viewers</dt>
                <dd>{inv.viewers.length ? inv.viewers.map((v) => nameOf(v)).join(", ") : "None"}</dd>
              </div>
              <div>
                <dt>Cleared in</dt>
                <dd>{loops.length ? loops.map((l) => `loop #${l.id}`).join(", ") : "No loop yet"}</dd>
              </div>
            </dl>
            <div className="row">
              {!a && (
                <button className="btn red" onClick={unseal}>
                  {party || isViewer ? "Unseal the amounts" : "Try to unseal"}
                </button>
              )}
              {isDebtor && inv.status === InvoiceStatus.Proposed && (
                <>
                  <button className="btn red" onClick={() => engine && me && act(`Accepting invoice #${id}`, (s) => engine.accept(me, id, s))}>
                    Accept
                  </button>
                  <button className="btn ghost" onClick={() => engine && me && act(`Rejecting invoice #${id}`, (s) => engine.reject(me, id, s))}>
                    Reject
                  </button>
                </>
              )}
              {isDebtor && inv.status === InvoiceStatus.Active && (
                <Link className="btn red" href={`/settle?invoice=${id}`}>
                  Pay this
                </Link>
              )}
              {isCreditor && inv.status === InvoiceStatus.Active && (
                <button className="btn ghost" onClick={() => engine && me && act(`Closing invoice #${id}`, (s) => engine.close(me, id, s))}>
                  Close as paid or forgiven
                </button>
              )}
            </div>
          </article>

          <div style={{ display: "grid", gap: 18 }}>
            <div className="panel hem">
              <h3>What you can do here</h3>
              {party ? (
                <p className="muted small">
                  You are the {isCreditor ? "creditor" : "debtor"}. You and {nameOf(isCreditor ? inv.debtor : inv.creditor)} can decrypt both amounts. A
                  third firm, the clearing bot and the public see only that this invoice exists, its due date and its status.
                </p>
              ) : isViewer ? (
                <p className="muted small">A firm on this invoice shared it with you, so you can decrypt it.</p>
              ) : (
                <p className="muted small">
                  You are not on this invoice. You see that {nameOf(inv.debtor)} owes {nameOf(inv.creditor)}, because the list of who owes whom is public.
                  The amounts stay sealed for you: the contract never allowed your key.
                </p>
              )}
              {inv.status === InvoiceStatus.Active && (
                <p className="small" style={{ marginBottom: 0 }}>
                  This invoice can be cleared in a loop when both firms have clearing turned on.{" "}
                  <Link href="/concord" className="linkish">
                    See loops
                  </Link>
                </p>
              )}
            </div>

            {party && (
              <div className="panel">
                <h3>Share with an accountant</h3>
                <p className="muted small">The viewer can decrypt this invoice, now and after every change. Up to four viewers. This cannot be taken back.</p>
                <div className="row">
                  <input
                    className="input"
                    style={{ flex: "1 1 220px" }}
                    placeholder="Viewer wallet address (0x…)"
                    value={viewer}
                    spellCheck={false}
                    onChange={(e) => setViewer(e.target.value.trim())}
                    aria-label="Viewer wallet address"
                  />
                  <button
                    className="btn ghost"
                    disabled={!isAddress(viewer, { strict: false })}
                    onClick={() =>
                      engine &&
                      me &&
                      act(`Sharing invoice #${id} with ${short(viewer)}`, async (s) => {
                        await engine.share(me, id, viewer.toLowerCase() as Address, s);
                        setViewer("");
                      })
                    }
                  >
                    Share
                  </button>
                </div>
              </div>
            )}

            {loops.length > 0 && (
              <div className="panel">
                <h3>Loops that touched it</h3>
                <ol className="history">
                  {loops.map((l) => (
                    <li key={l.id}>
                      <b>Loop #{l.id}</b>
                      <span className="muted">
                        {l.ids.length} invoices: {l.ids.map((x) => `#${x}`).join(" → ")}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </div>
      </NeedMe>
    </>
  );
}
