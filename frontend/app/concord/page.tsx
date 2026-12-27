"use client";

import Link from "next/link";
import { useState } from "react";
import ClearingSwitch, { ClearingTerms } from "@/components/ClearingSwitch";
import LoopGraph from "@/components/LoopGraph";
import { NeedMe, PageHead } from "@/components/Page";
import Sealed from "@/components/Sealed";
import { EXPLORER } from "@/lib/env";
import { dateOf } from "@/lib/format";
import { useNet } from "@/lib/net";

export default function Concord() {
  const { me, snap, engine, run, refresh, taken, remember, activity } = useNet();
  const [last, setLast] = useState<{ found: number; total: number } | null>(null);
  const found = last?.total === snap.cycles.length ? last.found : null; // old news once more loops are cleared

  const mine = new Set(snap.invoices.filter((i) => i.mine).map((i) => i.id));
  const loops = snap.cycles.filter((c) => c.ids.some((id) => mine.has(id))).reverse();
  const known = loops.every((c) => taken[c.id] !== undefined);
  const total = known ? loops.reduce((t, c) => t + taken[c.id], 0n) : null;

  const check = () =>
    engine &&
    run("Checking for loops", async (step) => {
      const n = await engine.checkLoops(step);
      setLast({ found: n, total: snap.cycles.length + n });
      await refresh();
    });

  const show = () => me && engine && run("Decrypting what your loops cleared", async (step) => remember({ taken: await engine.revealTaken(me, loops.map((c) => c.id), step) }));

  return (
    <>
      <PageHead
        title="Clearing"
        lede="When debts go round in a loop, the smallest amount comes off every one of them and no money moves. A bot finds the loops. It sees code numbers instead of firms, and no amounts."
      />
      <NeedMe why="clear your debts">
        <div className="concord">
          <div className="panel" style={{ padding: "clamp(10px,2vw,22px)" }}>
            <LoopGraph />
          </div>
          <aside style={{ display: "grid", gap: 18 }}>
            <div className="panel" style={{ display: "grid", gap: 14 }}>
              <ClearingSwitch />
              <ClearingTerms />
            </div>

            <div className="panel" style={{ display: "grid", gap: 12 }}>
              <h3>Find loops</h3>
              <p className="muted small" style={{ margin: 0 }}>
                The bot looks every time an invoice is accepted, so you do not have to do anything. You can also ask it to look now.
              </p>
              <button className="btn red" style={{ justifySelf: "start" }} onClick={check} disabled={activity?.state === "run"}>
                Check for loops now
              </button>
              {found !== null && (
                <p className="small" role="status" style={{ margin: 0 }}>
                  {found ? `Cleared ${found} loop${found === 1 ? "" : "s"}. ` : "There is no loop to clear now. "}
                  {!found && "A loop needs open invoices that go round, with clearing on at both sides of each one."}
                </p>
              )}
            </div>

            <div className="panel" style={{ display: "grid", gap: 12 }}>
              <h3>Loops you were in ({loops.length})</h3>
              {loops.length === 0 ? (
                <p className="muted small" style={{ margin: 0 }}>
                  None of your invoices has been in a loop yet.
                </p>
              ) : (
                <>
                  <div className="row">
                    <Sealed value={total} size="mid" />
                    {known ? (
                      <span className="small muted">less to pay, and less to wait for</span>
                    ) : (
                      <button className="linkish" onClick={show}>
                        Show amounts
                      </button>
                    )}
                  </div>
                  <ol className="history">
                    {loops.map((c) => (
                      <li key={c.id}>
                        <Sealed value={taken[c.id]} />
                        <span>
                          off{" "}
                          {c.ids
                            .filter((id) => mine.has(id))
                            .map((id, n) => (
                              <span key={id}>
                                {n > 0 && " and "}
                                <Link className="linkish" href={`/invoice/${id}`}>
                                  #{id}
                                </Link>
                              </span>
                            ))}
                        </span>
                        <span className="muted">
                          {c.ids.length} firms{c.at ? `, ${dateOf(c.at)}` : ""}
                        </span>
                        {c.txHash && (
                          <a className="linkish tiny" href={`${EXPLORER}/tx/${c.txHash}`} target="_blank" rel="noreferrer">
                            Transaction
                          </a>
                        )}
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </div>
          </aside>
        </div>
      </NeedMe>
    </>
  );
}
