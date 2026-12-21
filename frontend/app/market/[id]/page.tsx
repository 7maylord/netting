"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import type { Address } from "viem";
import { Bead, Who } from "@/components/Bead";
import Ladder, { countdown } from "@/components/Ladder";
import { NeedMe, PageHead } from "@/components/Page";
import PressSeal from "@/components/PressSeal";
import Sealed from "@/components/Sealed";
import { dateOf, naira, same } from "@/lib/format";
import { useNet } from "@/lib/net";
import { MemberState, POOL_STATE_NAME, PoolState } from "@/lib/types";

export default function PoolPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const { me, snap, poolMeta, engine, run, refresh, orders, remember, nameOf, live } = useNet();
  const [qty, setQty] = useState("");
  const pool = snap.pools.find((p) => p.id === id);

  if (!pool) {
    return (
      <>
        <PageHead kicker="Market · pool" title={<>Pool #{params.id}</>} />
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
    run("Unsealing your order", async (step) => {
      const v = await engine.revealOrder(me, id, me, step);
      remember({ orders: { [`${id}:${me.toLowerCase()}`]: v } });
    });

  const unsealOrders = () =>
    me &&
    engine &&
    run("Unsealing your buyers' orders", async (step) => {
      const out: Record<string, bigint> = {};
      for (const m of pool.members.filter((x) => pool.invoiceOf[x.toLowerCase()])) {
        out[`${id}:${m.toLowerCase()}`] = await engine.revealOrder(me, id, m as Address, step);
      }
      remember({ orders: out });
    });

  return (
    <>
      <PageHead
        kicker={`Market · pool #${id} · ${POOL_STATE_NAME[pool.state]}`}
        title={<>{meta?.product ?? `Pool #${id}`}</>}
        lede={meta?.note}
      />
      <NeedMe why="join this pool">
        <div className="grid-2" style={{ alignItems: "start" }}>
          <section className="panel hem" style={{ display: "grid", gap: 18 }}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <Who address={pool.supplier} sub="supplier" />
              <span className="clock small muted">
                {pool.state === PoolState.Open ? (left ? `closes in ${left}` : "deadline passed") : `closed ${dateOf(pool.deadline)}`}
              </span>
            </div>
            <Ladder pool={pool} unit={unit} />
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span className="fog">pool total: sealed for everyone, the supplier too</span>
              {pool.state === PoolState.Succeeded && <span className="pill ok">Tier {pool.tierReached} reached</span>}
              {pool.state === PoolState.Failed && <span className="pill failed">No tier reached</span>}
            </div>
            <div>
              <div className="hint" style={{ marginBottom: 8 }}>
                Members ({pool.activeMembers}) · order sizes stay sealed
              </div>
              <div className="members">
                {pool.members.length === 0 && <span className="muted small">Nobody has joined yet.</span>}
                {pool.members.map((m) => {
                  const st = pool.memberState[m.toLowerCase()];
                  const o = orders[`${id}:${m.toLowerCase()}`];
                  return (
                    <span key={m} className={`member ${st === MemberState.Cancelled ? "cancelled" : ""}`}>
                      <Bead address={m} size="s" />
                      {nameOf(m)}
                      {isSupplier && o !== undefined && <span className="mono"> · {o.toString()}</span>}
                    </span>
                  );
                })}
              </div>
            </div>
            <p className="small muted" style={{ margin: 0 }}>
              Buyers pay {pool.creditDays} days after close, by {dateOf(due)}. Each order becomes an invoice for order × tier price, already accepted.
            </p>
          </section>

          <section style={{ display: "grid", gap: 18 }}>
            {isSupplier ? (
              <div className="panel">
                <h3>This is your pool</h3>
                <p className="muted small">
                  You cannot join it. You see each order only after the pool succeeds and that order is turned into an invoice, because you must deliver
                  it. The total stays sealed even for you.
                </p>
                {Object.keys(pool.invoiceOf).length > 0 && (
                  <button className="btn ghost" onClick={unsealOrders}>
                    Unseal your buyers&apos; orders
                  </button>
                )}
              </div>
            ) : pool.state === PoolState.Open && beforeDeadline ? (
              <div className="panel hem" style={{ display: "grid", gap: 14 }}>
                <h3>{isMember ? "Your sealed order" : "Join with a sealed order"}</h3>
                {isMember && (
                  <div className="row">
                    <Sealed value={myOrder} size="mid" format={(v) => `${v.toLocaleString()} ${unit}s`} />
                    {myOrder === undefined && (
                      <button className="linkish" onClick={unsealMine}>
                        Unseal
                      </button>
                    )}
                  </div>
                )}
                <label className="field">
                  <span>{isMember ? "Change it to" : `How many ${unit}s?`}</span>
                  <input className="input big" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} placeholder="400" />
                </label>
                {qOk && (
                  <div className="small muted" style={{ display: "grid", gap: 2 }}>
                    <span>Only your browser knows this number. If the pool reaches a tier you would owe:</span>
                    {pool.tiers.map((t, i) => (
                      <span key={i} className="mono">
                        tier {i + 1}: {naira(q! * t.unitPrice)}
                      </span>
                    ))}
                  </div>
                )}
                <div className="row">
                  <PressSeal
                    disabled={!qOk || !me}
                    onSeal={() =>
                      engine &&
                      me &&
                      act(isMember ? "Changing your sealed order" : `Joining pool #${id}`, async (s) => {
                        if (isMember) await engine.changeOrder(me, id, q!, s);
                        else await engine.join(me, id, q!, s);
                        remember({ orders: { [`${id}:${me.toLowerCase()}`]: q! } });
                        setQty("");
                      })
                    }
                  >
                    {isMember ? "Hold to reseal" : "Hold to seal my order"}
                  </PressSeal>
                  {isMember && (
                    <button className="btn ghost" onClick={() => engine && me && act("Cancelling your order", (s) => engine.cancelOrder(me, id, s))}>
                      Cancel my order
                    </button>
                  )}
                </div>
                {!live && (
                  <button
                    className="linkish small"
                    style={{ justifySelf: "start" }}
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
                  Anyone can close the pool now. The contract compares the sealed total with each tier and makes only the tier number decryptable.
                </p>
                <button className="btn red" onClick={() => engine && me && act(`Closing pool #${id}`, (s) => engine.closePool(me, id, s))}>
                  Close the pool
                </button>
              </div>
            )}

            {pool.state === PoolState.Closing && (
              <div className="panel">
                <h3>Reveal the tier, only the tier</h3>
                <p className="muted small">
                  The Zama KMS decrypts the tier number in public and signs a proof. The contract checks the proof and records the tier. The total stays
                  sealed.
                </p>
                <button className="btn red" onClick={() => engine && me && act(`Finalizing pool #${id}`, (s) => engine.finalizePool(me, id, s))}>
                  Reveal the tier
                </button>
              </div>
            )}

            {pool.state === PoolState.Succeeded && toInvoice > 0 && (
              <div className="panel">
                <h3>Turn orders into invoices</h3>
                <p className="muted small">
                  {toInvoice} {toInvoice === 1 ? "member is" : "members are"} left. Each gets an accepted invoice to {nameOf(pool.supplier)} for their order ×
                  the tier {pool.tierReached} price. Anyone can run this.
                </p>
                <button className="btn red" onClick={() => engine && me && act("Issuing pool invoices", (s) => engine.invoiceBatch(me, id, 20, s))}>
                  Issue invoices
                </button>
              </div>
            )}

            {myInvoice ? (
              <div className="panel">
                <h3>Your invoice is ready</h3>
                <p className="muted small">You owe {nameOf(pool.supplier)} for your order at the tier price. The amount is sealed for everyone but the two of you.</p>
                <Link className="btn" href={`/invoice/${myInvoice}`}>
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
