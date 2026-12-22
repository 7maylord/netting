"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { Bead, Who } from "@/components/Bead";
import { NeedMe, PageHead } from "@/components/Page";
import PressSeal from "@/components/PressSeal";
import Sealed from "@/components/Sealed";
import { dateOf, fromUnits, money, relDays, same, sym, toUnits } from "@/lib/format";
import { useNet } from "@/lib/net";
import { InvoiceStatus } from "@/lib/types";

const ALL = 2n ** 64n - 1n; // the contract pays min(amount, outstanding)

function Settle() {
  const search = useSearchParams();
  const { me, snap, amounts, balance, engine, run, refresh, remember, nameOf } = useNet();
  const payables = useMemo(
    () => snap.invoices.filter((i) => same(i.debtor, me ?? "") && i.status === InvoiceStatus.Active).sort((a, b) => a.dueDate - b.dueDate),
    [snap.invoices, me],
  );
  const pre = Number(search.get("invoice"));
  const [pick, setPick] = useState<number | null>(Number.isFinite(pre) && pre > 0 ? pre : null);
  const [amount, setAmount] = useState("");
  const [flying, setFlying] = useState(0);
  const inv = payables.find((i) => i.id === pick) ?? payables[0];
  const a = inv ? amounts[inv.id] : undefined;

  let units: bigint | null = null;
  try {
    units = amount ? toUnits(amount) : null;
  } catch {
    units = null;
  }

  const unsealBal = () => me && engine && run("Unsealing your balance", async (s) => remember({ balance: await engine.revealBalance(me, s) }));
  const unsealInv = () =>
    me && engine && inv && run(`Unsealing invoice #${inv.id}`, async (s) => remember({ amounts: await engine.revealInvoices(me, [inv.id], s) }));

  const pay = (value: bigint) =>
    me &&
    engine &&
    inv &&
    run(`Paying ${nameOf(inv.creditor)}`, async (step) => {
      await engine.pay(me, inv.id, value, step);
      setFlying((f) => f + 1);
      setAmount("");
      // what moved stays secret on chain; refresh what we can read
      const [after, bal] = await Promise.all([engine.revealInvoices(me, [inv.id], step), balance !== null ? engine.revealBalance(me, step) : Promise.resolve(null)]);
      remember({ amounts: after, ...(bal !== null ? { balance: bal } : {}) });
      await refresh();
    });

  return (
    <NeedMe why="pay what you owe">
      <div className="grid-2" style={{ alignItems: "start" }}>
        <section style={{ display: "grid", gap: 18 }}>
          <div className="panel hem" style={{ display: "grid", gap: 12 }}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h3>Your {sym} balance</h3>
              <span className="pill">confidential token</span>
            </div>
            <div className="row">
              <Sealed value={balance} size="big" />
              {balance === null && (
                <button className="linkish" onClick={unsealBal}>
                  Unseal
                </button>
              )}
            </div>
            <div className="row">
              <button
                className="btn ghost small"
                onClick={() =>
                  me &&
                  engine &&
                  run(`Minting 1,000,000 test ${sym}`, async (s) => {
                    await engine.faucet(me, toUnits("1000000"), s); // cUSDCMock mints at most 1,000,000 a call
                    if (balance !== null) remember({ balance: await engine.revealBalance(me, s) });
                  })
                }
              >
                Get 1m test {sym}
              </button>
              <span className="tiny muted">Test token on BSC testnet. Only you can read your balance.</span>
            </div>
          </div>

          <div className="panel" style={{ display: "grid", gap: 10 }}>
            <h3>What you owe ({payables.length})</h3>
            {payables.length === 0 && (
              <p className="muted small" style={{ margin: 0 }}>
                Nothing to pay. <Link href="/ledger">See your ledger</Link>
              </p>
            )}
            {payables.map((i) => (
              <button
                key={i.id}
                className="loop"
                aria-pressed={inv?.id === i.id}
                onClick={() => {
                  setPick(i.id);
                  setAmount("");
                }}
              >
                <span className="row" style={{ justifyContent: "space-between" }}>
                  <Who address={i.creditor} size="s" />
                  <Sealed value={amounts[i.id]?.outstanding} />
                </span>
                <span className="tiny muted">
                  #{i.id} · due {dateOf(i.dueDate)} ({relDays(i.dueDate, snap.now)})
                </span>
              </button>
            ))}
          </div>
        </section>

        {inv && (
          <section className="tag-card" aria-live="polite">
            <span className="kicker">Pay invoice #{inv.id}</span>
            <div className="parties">
              <Who address={inv.debtor} sub="pays" />
              <div className="coin-run" aria-hidden="true">
                <svg viewBox="0 0 300 74" preserveAspectRatio="none">
                  <path className="path" d="M24 56 Q150 -14 276 56" />
                  {flying > 0 && (
                    <circle key={flying} className="coin" r="11">
                      <animateMotion dur="1.2s" fill="freeze" path="M24 56 Q150 -14 276 56" />
                    </circle>
                  )}
                </svg>
              </div>
              <Who address={inv.creditor} sub="is paid" />
            </div>
            <div className="figures">
              <div>
                <div className="muted small">Still owed</div>
                <div className="row">
                  <Sealed value={a?.outstanding} size="big" />
                  {!a && (
                    <button className="linkish" onClick={unsealInv}>
                      Unseal
                    </button>
                  )}
                </div>
              </div>
            </div>
            <label className="field">
              <span className="muted">Amount to pay, in {sym}</span>
              <input
                className="input big"
                style={{ background: "#fffaf0", color: "var(--ink)", borderColor: "rgba(14,19,48,0.2)" }}
                inputMode="decimal"
                placeholder={a ? fromUnits(a.outstanding).toLocaleString("en-US") : "1,500,000"}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <div className="row">
              <PressSeal onSeal={() => units && pay(units)} disabled={!units || units <= 0n}>
                Hold to pay {units ? money(units, true) : ""}
              </PressSeal>
              <button className="btn ghost" onClick={() => pay(ALL)}>
                Pay all that is left
              </button>
            </div>
            <p className="small muted" style={{ margin: 0 }}>
              The contract never takes more than is owed. If your balance is too low, the token moves nothing and the invoice does not change. The chain
              records that you paid, never how much. The first payment also lets Netting move your {sym} for invoices (one extra signature).
            </p>
            <div className="row tiny muted">
              <Bead address={inv.creditor} size="s" /> {nameOf(inv.creditor)} sees the new balance when they unseal the invoice.
            </div>
          </section>
        )}
      </div>
    </NeedMe>
  );
}

export default function SettlePage() {
  return (
    <>
      <PageHead
        kicker="Pay · Moneta, keeper of the mint"
        title={
          <>
            Pay what is left. <em>Keep the amount between you.</em>
          </>
        }
        lede="After clearing, most invoices are smaller. Pay the rest in a confidential stablecoin: the payment amount is encrypted from your browser to the other firm."
      />
      <Suspense fallback={<div className="empty">Reading the loom…</div>}>
        <Settle />
      </Suspense>
    </>
  );
}
