"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { Bead, Who } from "@/components/Bead";
import { NeedMe, PageHead } from "@/components/Page";
import Sealed from "@/components/Sealed";
import { dateOf, fromUnits, money, relDays, short, sym, toUnits } from "@/lib/format";
import { useNet } from "@/lib/net";
import { GROUP, groupOf, InvoiceStatus } from "@/lib/types";

const ALL = 2n ** 64n - 1n; // the contract pays min(amount, outstanding)

function Settle() {
  const search = useSearchParams();
  const { me, snap, amounts, balance, engine, run, runThenRead, remember, nameOf, activity } = useNet();
  const busy = activity?.state === "run"; // one payment at a time
  const payables = useMemo(
    () => snap.invoices.filter((i) => i.mine === "debtor" && i.status === InvoiceStatus.Active).sort((a, b) => a.dueDate - b.dueDate),
    [snap.invoices],
  );
  const pre = Number(search.get("invoice"));
  const [pick, setPick] = useState<number | null>(Number.isFinite(pre) && pre > 0 ? pre : null);
  const [amount, setAmount] = useState("");
  const [move, setMove] = useState("");
  const inv = payables.find((i) => i.id === pick) ?? payables[0];
  const a = inv ? amounts[inv.id] : undefined;
  const parse = (v: string) => {
    try {
      const n = v ? toUnits(v) : 0n;
      return n > 0n && n < 2n ** 64n ? n : null;
    } catch {
      return null;
    }
  };
  const units = parse(amount);
  const moving = parse(move);
  // the accounts whose balances this payment rewrites, mine and the other firm's groups
  const groups = me && inv ? [...new Set([me, inv.creditor].map((f) => groupOf(snap.accounts, f)))] : [];
  const crowd = snap.accounts.filter((_, i) => groups.includes(Math.floor(i / GROUP))).length;

  const unsealBal = () => me && engine && run("Decrypting your balance", async (s) => remember({ balance: await engine.revealBalance(me, s) }));
  const unsealInv = () =>
    me && engine && inv && run(`Decrypting invoice #${inv.id}`, async (s) => remember({ amounts: await engine.revealInvoices(me, [inv.id], s) }));

  /** An action on my own account, and then its balance. */
  const onAccount = (label: string, act: (step: (s: string) => void) => Promise<void>) =>
    me &&
    engine &&
    runThenRead(
      label,
      (step) => act(step).then(() => setMove("")),
      "Done. Reading your new balance",
      async (step) => remember({ balance: await engine.revealBalance(me, step) }),
    );

  const pay = (value: bigint) =>
    me &&
    engine &&
    inv &&
    runThenRead(
      `Paying ${nameOf(inv.creditor)}`,
      (step) => engine.pay(me, inv.id, value, step).then(() => setAmount("")),
      "Paid. Reading the new amounts",
      async (step) => {
        const [after, bal] = await Promise.all([engine.revealInvoices(me, [inv.id], step), balance !== null ? engine.revealBalance(me, step) : Promise.resolve(null)]);
        remember({ amounts: after, ...(bal !== null ? { balance: bal } : {}) });
      },
    );

  return (
    <NeedMe why="pay what you owe">
      <div className="grid-2" style={{ alignItems: "start" }}>
        <section style={{ display: "grid", gap: 18 }}>
          <div className="panel" style={{ display: "grid", gap: 12 }}>
            <h3>Your account</h3>
            <div className="row">
              <Sealed value={balance} size="big" />
              {balance === null && (
                <button className="linkish" onClick={unsealBal}>
                  Show balance
                </button>
              )}
            </div>
            <div className="row">
              <button
                className="btn ghost small"
                disabled={busy}
                onClick={() => onAccount(`Getting 1,000,000 test ${sym}`, (s) => engine!.faucet(me!, toUnits("1000000"), s)) /* the test token gives at most 1,000,000 a call */}
              >
                Get 1m test {sym}
              </button>
            </div>
            <label className="field">
              <span>Move money, in {sym}</span>
              <input className="input" inputMode="decimal" placeholder="250,000" value={move} onChange={(e) => setMove(e.target.value)} />
            </label>
            <div className="row">
              <button className="btn ghost small" disabled={busy || !moving} onClick={() => onAccount("Taking money out", (s) => engine!.withdraw(me!, moving!, s))}>
                Take out
              </button>
              <button className="btn ghost small" disabled={busy || !moving} onClick={() => onAccount("Adding money from your wallet", (s) => engine!.deposit(me!, moving!, s))}>
                Add from my wallet
              </button>
            </div>
            <span className="tiny muted">
              Money you take out goes to your own wallet{me ? ` (${short(me)})` : ""}. Everyone can see that money went in or out, not how much. If there is
              not enough, taking out empties the account, and adding moves nothing.
            </span>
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
                  #{i.id}, due {dateOf(i.dueDate)} ({relDays(i.dueDate, snap.now)})
                </span>
              </button>
            ))}
          </div>
        </section>

        {inv && (
          <section className="tag-card" aria-live="polite">
            <span className="kicker">Pay invoice #{inv.id}</span>
            <div className="parties">
              <Who address={inv.debtor} />
              <span className="to">pays</span>
              <Who address={inv.creditor} />
            </div>
            <div className="figures">
              <div>
                <div className="muted small">Still owed</div>
                <div className="row">
                  <Sealed value={a?.outstanding} size="big" />
                  {!a && (
                    <button className="linkish" onClick={unsealInv}>
                      Show amount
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
              <button className="btn red" onClick={() => units && pay(units)} disabled={busy || !units || units <= 0n}>
                Pay {units ? money(units) : ""}
              </button>
              <button className="btn ghost" onClick={() => pay(ALL)} disabled={busy}>
                Pay all that is left
              </button>
            </div>
            <p className="small muted" style={{ margin: 0 }}>
              The contract never takes more than is owed. If your account holds less than that, nothing moves and the invoice does not change. Everyone can
              see that this invoice was paid, not by whom or how much. The payment hides among the {crowd} firms whose balances it rewrites
              {crowd < GROUP ? ", so it hides better as more firms join" : ""}.
            </p>
            <div className="row tiny muted">
              <Bead address={inv.creditor} size="s" /> {nameOf(inv.creditor)} sees the new balance when they open the invoice.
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
        title="Pay an invoice"
        lede="Pay what is left from your private account. Only you and the other firm can read the amount."
      />
      <Suspense fallback={<div className="empty">Loading…</div>}>
        <Settle />
      </Suspense>
    </>
  );
}
