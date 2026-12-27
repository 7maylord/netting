"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import type { Address } from "viem";
import { Who } from "@/components/Bead";
import FirmPicker from "@/components/FirmPicker";
import { Choice, NeedMe, PageHead } from "@/components/Page";
import Sealed from "@/components/Sealed";
import { dateOf, relDays, short } from "@/lib/format";
import { useNet } from "@/lib/net";
import { InvoiceStatus, STATUS_NAME } from "@/lib/types";

export default function InvoicePage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const { me, snap, amounts, engine, run, remember, refresh, nameOf, clearing, checkLoops } = useNet();
  const [viewer, setViewer] = useState<Address | null>(null);
  const [clears, setClears] = useState<boolean | null>(null); // null: as the firm chose for all its invoices
  const inv = snap.invoices.find((i) => i.id === id);
  const a = amounts[id];

  if (!inv) {
    return (
      <>
        <PageHead title={`Invoice #${Number.isFinite(id) ? id : "?"}`} />
        <NeedMe why="see invoices">
          <div className="empty">
            There is no invoice #{params.id}. <Link href="/ledger">Back to your ledger</Link>
          </div>
        </NeedMe>
      </>
    );
  }

  const isCreditor = inv.mine === "creditor";
  const isDebtor = inv.mine === "debtor";
  const party = isCreditor || isDebtor;
  const partner = isCreditor ? inv.debtor : inv.creditor;
  const mayClear = inv.clears.creditor && inv.clears.debtor;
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
    run(`Decrypting invoice #${id}`, async (step) => {
      const out = await engine.revealInvoices(me, [id], step);
      remember({ amounts: out });
    });

  const paid = a ? a.original - a.outstanding : null;

  return (
    <>
      <PageHead
        title={party ? `${nameOf(inv.debtor)} owes ${nameOf(inv.creditor)}` : inv.sharedBy ? `Invoice #${id}, shared by ${nameOf(inv.sharedBy)}` : `Invoice #${id}`}
      />
      <NeedMe why="see this invoice">
        <div className="grid-2" style={{ alignItems: "start" }}>
          <article className="tag-card">
            <span className="kicker">
              Invoice #{id} <span className={`pill ${st.toLowerCase()}`}>{st}</span>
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
                  {party || inv.sharedBy ? "Show amounts" : "Try to show amounts"}
                </button>
              )}
              {isDebtor && inv.status === InvoiceStatus.Proposed && (
                <>
                  <button
                    className="btn red"
                    onClick={() =>
                      engine &&
                      me &&
                      act(`Accepting invoice #${id}`, async (s) => {
                        await engine.accept(me, id, clears ?? clearing, s);
                        void checkLoops(); // this debt may close a loop
                      })
                    }
                  >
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
            {isDebtor && inv.status === InvoiceStatus.Proposed && (
              <div className="panel">
                <Choice on={clears ?? clearing} set={setClears} title="Let loops go through it">
                  Once you accept, this debt can be cleared against what other firms owe you.
                </Choice>
              </div>
            )}

            <div className="panel">
              <h3>{party ? "What everyone else sees" : "What you can see"}</h3>
              {party ? (
                <p className="muted small">
                  Two wallets, <span className="mono">{short(inv.wallets.debtor)}</span> and <span className="mono">{short(inv.wallets.creditor)}</span>, the
                  due date and the status. {inv.poolId ? "The supplier of a group buy is public, its buyers are not." : `You and ${nameOf(partner)} use them only with each other, so nobody can tell that they are yours.`}{" "}
                  {inv.viewers.length ? `Only you, ${nameOf(partner)} and the viewers` : `Only you and ${nameOf(partner)}`} can read the amounts.
                </p>
              ) : inv.sharedBy ? (
                <p className="muted small">
                  {nameOf(inv.sharedBy)} let you read the amounts on this invoice. The names of the two firms are not part of it: ask {nameOf(inv.sharedBy)}.
                </p>
              ) : (
                <p className="muted small">
                  You are not on this invoice, so you see what everyone sees: two wallets, a due date and a status. Which firms they belong to, and the
                  amounts, stay hidden.
                </p>
              )}
              {party && inv.status === InvoiceStatus.Active && (
                <p className="small" style={{ marginBottom: 0 }}>
                  {mayClear ? "Loops can go through this invoice. " : `No loop can touch this invoice, because ${inv.clears[inv.mine!] ? nameOf(partner) : "you"} ${inv.clears[inv.mine!] ? "keeps" : "keep"} clearing off. `}
                  <Link href="/concord" className="linkish">
                    Clearing
                  </Link>
                </p>
              )}
            </div>

            {party && inv.viewers.length < 4 && (
              <div className="panel" style={{ display: "grid", gap: 14 }}>
                <h3>Share with a bank or an accountant</h3>
                <p className="muted small" style={{ margin: 0 }}>
                  They can read the amounts on this invoice, now and after every change. This cannot be taken back. They need a Netting account.
                </p>
                <FirmPicker label="Who may read it?" value={viewer} onChange={setViewer} exclude={[partner, ...inv.viewers]} />
                <button
                  className="btn ghost"
                  style={{ justifySelf: "start" }}
                  disabled={!viewer}
                  onClick={() =>
                    engine &&
                    me &&
                    viewer &&
                    act(`Sharing invoice #${id} with ${nameOf(viewer)}`, async (s) => {
                      await engine.share(me, id, viewer, s);
                      setViewer(null);
                    })
                  }
                >
                  Share
                </button>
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
