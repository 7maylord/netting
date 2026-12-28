"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import type { Address } from "viem";
import { Bead, Who } from "@/components/Bead";
import Icon from "@/components/Icon";
import Ladder, { countdown } from "@/components/Ladder";
import { Choice, NeedMe, PageHead } from "@/components/Page";
import Sealed from "@/components/Sealed";
import { dateOf, money, same } from "@/lib/format";
import { useNet } from "@/lib/net";
import { MemberState, POOL_STATE_NAME, PoolState } from "@/lib/types";

export default function PoolPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const { me, snap, poolMeta, engine, run, refresh, orders, remember, nameOf, live, activity, clearing, checkLoops } = useNet();
  const busy = activity?.state === "run";
  const [qty, setQty] = useState("");
  const [clears, setClears] = useState<boolean | null>(null); // null: as the firm chose for all its invoices
  const [fresh, setFresh] = useState(false);
  const pool = snap.pools.find((p) => p.id === id);

  if (!pool) {
    return (
      <>
        <PageHead title={`Pool #${params.id}`} />
        <NeedMe why="see this pool">
          <div className="empty">
            There is no pool #{params.id}. <Link href="/market">Back to the market</Link>
          </div>
        </NeedMe>
      </>
    );
  }

  const meta = poolMeta[id];
  const unit = meta?.unit ?? "unit";
  const isSupplier = same(pool.supplier, me ?? "");
  const myState = me ? pool.memberState[me.toLowerCase()] ?? MemberState.None : MemberState.None;
  const isMember = myState === MemberState.Active;
  const beforeDeadline = snap.now <= pool.deadline;
  const left = countdown(pool.deadline, snap.now);
  const myOrder = me ? orders[`${id}:${me.toLowerCase()}`] : undefined;
  const myInvoice = me ? pool.invoiceOf[me.toLowerCase()] : undefined;
  const toInvoice = pool.members.length - pool.nextToInvoice;
  const due = pool.deadline + pool.creditDays * 86400;
  const before = me && snap.pools.some((p) => p.id !== id && same(p.supplier, pool.supplier) && me.toLowerCase() in p.memberState);

  let q: bigint | null = null;
  try {
    q = qty ? BigInt(qty) : null;
  } catch {
    q = null;
  }
  const qOk = q !== null && q > 0n && q <= 1_000_000n;

  const act = (label: string, fn: (step: (s: string) => void) => Promise<unknown>) =>
    run(label, async (step) => {
      await fn(step);
      await refresh();
    });

  const unsealMine = () =>
    me &&
    engine &&
    run("Decrypting your order", async (step) => {
      const v = await engine.revealOrder(me, id, me, step);
      remember({ orders: { [`${id}:${me.toLowerCase()}`]: v } });
    });

  const unsealOrders = () =>
    me &&
    engine &&
    run("Decrypting your buyers' orders", async (step) => {
      const out: Record<string, bigint> = {};
      for (const m of pool.members.filter((x) => pool.invoiceOf[x.toLowerCase()])) {
        out[`${id}:${m.toLowerCase()}`] = await engine.revealOrder(me, id, m as Address, step);
      }
      remember({ orders: out });
    });

  return (
    <>
      <PageHead
        title={meta?.product ?? `Pool #${id}`}
        lede={meta?.note}
      />
      <NeedMe why="join this pool">
        <div className="grid-2">
          <section className="panel">
            <h3>
              Pool #{id} <span className={`pill ${POOL_STATE_NAME[pool.state].toLowerCase()}`}>{POOL_STATE_NAME[pool.state]}</span>
            </h3>
            <div className="row apart">
              <Who address={pool.supplier} sub="supplier" />
              <span className="clock small muted">
                {pool.state === PoolState.Open ? (left ? `closes in ${left}` : "deadline passed") : `closed ${dateOf(pool.deadline)}`}
              </span>
            </div>
            <Ladder pool={pool} unit={unit} />
            <div className="row apart">
              <span className="fog">Nobody can read the pool total, not even the supplier</span>
              {pool.state === PoolState.Succeeded && <span className="pill ok">Tier {pool.tierReached} reached</span>}
              {pool.state === PoolState.Failed && <span className="pill failed">No tier reached</span>}
            </div>
            <div className="group">
              <div className="small muted">
                {pool.activeMembers} {pool.activeMembers === 1 ? "buyer" : "buyers"}
                {isMember ? ", including you" : ""}. {isSupplier ? "Only you can see who they are." : "Only the supplier can see who they are."}
              </div>
              {isSupplier && (
                <div className="chips">
                  {pool.members.map((m) => {
                    const st = pool.memberState[m.toLowerCase()];
                    const o = orders[`${id}:${m.toLowerCase()}`];
                    return (
                      <span key={m} className={`member ${st === MemberState.Cancelled ? "cancelled" : ""}`}>
                        <Bead address={m} size="s" />
                        {nameOf(m)}
                        {o !== undefined && <span className="figure">{o.toLocaleString()}</span>}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
            <p className="small muted">
              Buyers pay {pool.creditDays} days after close, by {dateOf(due)}. Each order becomes an invoice for order × tier price, already accepted.
            </p>
          </section>

          <section className="stack">
            {isSupplier ? (
              <div className="panel">
                <h3>This is your pool</h3>
                <p className="muted small">
                  You cannot join it. You see who joins, but each order only after the pool succeeds and that order is turned into an invoice, because you
                  must deliver it. Nobody can read the total, not even you.
                </p>
                {Object.keys(pool.invoiceOf).length > 0 && (
                  <button className="btn" onClick={unsealOrders}>
                    <Icon name="eye" />
                    Show your buyers&apos; orders
                  </button>
                )}
              </div>
            ) : pool.state === PoolState.Open && beforeDeadline ? (
              <div className="panel">
                <h3>{isMember ? "Your order" : "Join this pool"}</h3>
                {isMember && (
                  <div className="row">
                    <Sealed value={myOrder} size="mid" format={(v) => v.toLocaleString()} />
                    {unit}s
                    {myOrder === undefined && (
                      <button className="linkish" onClick={unsealMine}>
                        <Icon name="eye" />
                        Show order
                      </button>
                    )}
                  </div>
                )}
                <label className="field">
                  <span>{isMember ? "Change it to" : `How many ${unit}s?`}</span>
                  <input className="input big" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} placeholder="e.g. 400" />
                </label>
                {qOk && (
                  <div className="small muted group">
                    <span>Only your browser knows this number. If the pool reaches a tier you would owe:</span>
                    {pool.tiers.map((t, i) => (
                      <span key={i} className="figure">
                        tier {i + 1}: {money(q! * t.unitPrice)}
                      </span>
                    ))}
                  </div>
                )}
                {!isMember && (
                  <>
                    <Choice on={clears ?? clearing} set={setClears} title="Let loops go through it">
                      What you will owe {nameOf(pool.supplier)} can then be cleared against what other firms owe you.
                    </Choice>
                    {before && (
                      <Choice on={fresh} set={setFresh} title="Use a new wallet for this pool">
                        You have bought from {nameOf(pool.supplier)} before. With a new wallet, nobody else can tell that it is the same buyer.
                      </Choice>
                    )}
                  </>
                )}
                <div className="row">
                  <button
                    className="btn red"
                    disabled={busy || !qOk || !me}
                    onClick={() =>
                      engine &&
                      me &&
                      act(isMember ? "Changing your order" : `Joining pool #${id}`, async (s) => {
                        if (isMember) await engine.changeOrder(me, id, q!, s);
                        else await engine.join(me, id, q!, { clears: clears ?? clearing, fresh }, s);
                        remember({ orders: { [`${id}:${me.toLowerCase()}`]: q! } });
                        setQty("");
                      })
                    }
                  >
                    {isMember ? "Change my order" : "Join the pool"}
                  </button>
                  {isMember && (
                    <button className="btn" onClick={() => engine && me && act("Cancelling your order", (s) => engine.cancelOrder(me, id, s))}>
                      Cancel my order
                    </button>
                  )}
                  {!qOk && <span className="small muted">{isMember ? "Enter the new number." : "Enter how many."}</span>}
                </div>
                {!live && (
                  <button
                    className="linkish small"
                    onClick={async () => {
                      await engine?.advance?.(pool.deadline - snap.now + 60);
                      await refresh();
                    }}
                  >
                    Demo: move the clock past the deadline
                  </button>
                )}
              </div>
            ) : null}

            {pool.state === PoolState.Open && !beforeDeadline && (
              <div className="panel">
                <h3>The window has closed</h3>
                <p className="muted small">
                  Anyone can close the pool now. The contract compares the encrypted total with each tier and makes only the tier number decryptable.
                </p>
                <button className="btn red" onClick={() => engine && me && act(`Closing pool #${id}`, (s) => engine.closePool(me, id, s))}>
                  Close the pool
                </button>
              </div>
            )}

            {pool.state === PoolState.Closing && (
              <div className="panel">
                <h3>Reveal the tier</h3>
                <p className="muted small">
                  The Zama KMS decrypts the tier number in public and signs a proof. The contract checks the proof and records the tier. The total stays
                  private.
                </p>
                <button className="btn red" onClick={() => engine && me && act(`Finalizing pool #${id}`, (s) => engine.finalizePool(me, id, s))}>
                  <Icon name="eye" />
                  Reveal the tier
                </button>
              </div>
            )}

            {pool.state === PoolState.Succeeded && toInvoice > 0 && (
              <div className="panel">
                <h3>Turn orders into invoices</h3>
                <p className="muted small">
                  {toInvoice} {toInvoice === 1 ? "buyer is" : "buyers are"} left. Each gets an accepted invoice to {nameOf(pool.supplier)} for their order ×
                  the tier {pool.tierReached} price. Anyone can run this.
                </p>
                <button
                  className="btn red"
                  onClick={() =>
                    engine &&
                    me &&
                    act("Issuing pool invoices", async (s) => {
                      await engine.invoiceBatch(me, id, 20, s);
                      void checkLoops(); // these debts may close a loop
                    })
                  }
                >
                  Issue invoices
                </button>
              </div>
            )}

            {myInvoice ? (
              <div className="panel">
                <h3>Your invoice is ready</h3>
                <p className="muted small">You owe {nameOf(pool.supplier)} for your order at the tier price. Only the two of you can read the amount.</p>
                <Link className="btn red" href={`/invoice/${myInvoice}`}>
                  Open invoice #{myInvoice}
                </Link>
              </div>
            ) : null}

            {pool.state === PoolState.Failed && (
              <div className="panel">
                <h3>No tier was reached</h3>
                <p className="muted small">The pool failed, so nobody owes anything. Nobody learned how far short it fell.</p>
              </div>
            )}

            {!isSupplier && myState === MemberState.Cancelled && pool.state === PoolState.Open && beforeDeadline && (
              <p className="small muted">You cancelled your order. You can join again with a new one.</p>
            )}
          </section>
        </div>
      </NeedMe>
    </>
  );
}
