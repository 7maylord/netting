"use client";

import { useMemo, useState } from "react";
import LoopGraph from "@/components/LoopGraph";
import { NeedMe, PageHead } from "@/components/Page";
import Sealed from "@/components/Sealed";
import { EXPLORER } from "@/lib/env";
import { findLoops, pickRound, type Loop } from "@/lib/graph";
import { short } from "@/lib/format";
import { useNet } from "@/lib/net";

export default function Concord() {
  const { me, snap, engine, run, refresh, nameOf, cleared, remember, live } = useNet();
  const [sel, setSel] = useState<number>(0);
  const [zapped, setZapped] = useState<number[]>([]);

  const loops = useMemo(() => findLoops(snap.invoices, snap.consent), [snap.invoices, snap.consent]);
  const blocked = useMemo(() => {
    const all = findLoops(snap.invoices, new Proxy({}, { get: () => true }) as Record<string, boolean>);
    const ok = new Set(loops.map((l) => [...l.ids].sort().join(",")));
    return all.filter((l) => !ok.has([...l.ids].sort().join(",")));
  }, [snap.invoices, loops]);
  const current: Loop | undefined = loops[sel] ?? loops[0];
  const myOn = me ? Boolean(snap.consent[me.toLowerCase()]) : false;

  const log = async (txHash?: string) => {
    if (!live || !txHash) return;
    await fetch("/api/clearing/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ txHash }) }).catch(() => null);
  };

  const clearLoops = (list: Loop[]) =>
    me &&
    engine &&
    run(list.length > 1 ? `Clearing ${list.length} loops` : `Clearing a loop of ${list[0].ids.length}`, async (step) => {
      for (const l of list) {
        const r = await engine.clear(me, l.ids, step);
        await log(r.txHash);
        setZapped((z) => [...z, ...l.ids]);
      }
      await new Promise((r) => setTimeout(r, 1400));
      setZapped([]);
      setSel(0);
      await refresh();
    });

  const toggle = () =>
    me && engine && run(myOn ? "Turning clearing off" : "Turning clearing on", async (step) => {
      await engine.setConsent(me, !myOn, step);
      await refresh();
    });

  const firmsOf = (l: Loop) => l.ids.map((id) => snap.invoices.find((i) => i.id === id)!.debtor);

  return (
    <>
      <PageHead
        kicker="Clearing · Concordia, goddess of agreement"
        title={
          <>
            Find the loops. <em>Cut the smallest thread.</em>
          </>
        }
        lede="This is the public picture: who owes whom, with no amounts. A loop of debts can be cleared by anyone. The contract finds the smallest amount in the loop under encryption and takes it off every invoice. Each firm's net position stays the same."
      />
      <NeedMe why="clear loops">
        <div className="concord">
          <div className="panel" style={{ padding: "clamp(10px,2vw,22px)" }}>
            <LoopGraph selected={current?.ids ?? []} zapped={zapped} />
          </div>
          <aside style={{ display: "grid", gap: 18 }}>
            <div className="panel hem" style={{ display: "grid", gap: 14 }}>
              <button className="switch" role="switch" aria-checked={myOn} onClick={toggle} disabled={!me}>
                <span className="track">
                  <span className="knob" />
                </span>
                <span>
                  <b>Clearing for {me ? nameOf(me) : "you"}</b>
                  <br />
                  <span className="small muted">{myOn ? "On. Your invoices can be cleared in loops." : "Off. No loop can touch your invoices."}</span>
                </span>
              </button>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="small muted">Total cleared from your receivables</span>
                <span className="row">
                  <Sealed value={cleared} />
                  {cleared === null && (
                    <button
                      className="linkish small"
                      onClick={() =>
                        me &&
                        engine &&
                        run("Unsealing your cleared total", async (s) => remember({ cleared: await engine.revealCleared(me, s) }))
                      }
                    >
                      Unseal
                    </button>
                  )}
                </span>
              </div>
            </div>

            <div className="panel" style={{ display: "grid", gap: 12 }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <h3>Loops ready ({loops.length})</h3>
                {loops.length > 1 && (
                  <button className="btn ghost small" onClick={() => clearLoops(pickRound(loops))}>
                    Clear a full round
                  </button>
                )}
              </div>
              {loops.length === 0 ? (
                <p className="muted small" style={{ margin: 0 }}>
                  No loop can be cleared now. A loop needs active invoices that go round, and every firm in it must have clearing on.
                </p>
              ) : (
                <div className="loops">
                  {loops.slice(0, 8).map((l, n) => (
                    <button key={l.ids.join("-")} className="loop" aria-pressed={current === l} onClick={() => setSel(n)}>
                      <span className="chain">
                        {firmsOf(l).map((f, k) => (
                          <span key={k} className="row" style={{ gap: 4 }}>
                            {nameOf(f).split(" ")[0]}
                            <span className="arrow">→</span>
                          </span>
                        ))}
                        {nameOf(firmsOf(l)[0]).split(" ")[0]}
                      </span>
                      <span className="tiny muted mono">
                        {l.ids.length} invoices: {l.ids.map((x) => `#${x}`).join(" ")}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {current && (
                <button className="btn red" onClick={() => clearLoops([current])}>
                  Clear this loop
                  <span className="stitch" />
                </button>
              )}
            </div>

            {blocked.length > 0 && (
              <div className="panel">
                <h3>Waiting for consent</h3>
                <ul style={{ margin: "8px 0 0", paddingLeft: 18 }} className="small">
                  {blocked.slice(0, 4).map((l) => {
                    const off = [...new Set(firmsOf(l).filter((f) => !snap.consent[f.toLowerCase()]))];
                    return (
                      <li key={l.ids.join("-")}>
                        A loop of {l.ids.length} through {firmsOf(l).map((f) => nameOf(f).split(" ")[0]).join(", ")} waits for {off.map((f) => nameOf(f)).join(" and ")} to
                        turn clearing on.
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            <div className="panel">
              <h3>Cleared so far</h3>
              {snap.cycles.length === 0 ? (
                <p className="muted small" style={{ margin: 0 }}>
                  No loop has been cleared yet.
                </p>
              ) : (
                <ol className="history">
                  {[...snap.cycles].reverse().map((c) => (
                    <li key={c.id}>
                      <b>Loop #{c.id}</b>
                      <span className="muted">{c.ids.map((x) => `#${x}`).join(" → ")}</span>
                      {c.txHash && (
                        <a className="linkish mono tiny" href={`${EXPLORER}/tx/${c.txHash}`} target="_blank" rel="noreferrer">
                          {short(c.txHash)}
                        </a>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </aside>
        </div>
      </NeedMe>
    </>
  );
}
