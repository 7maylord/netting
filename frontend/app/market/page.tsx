"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Who } from "@/components/Bead";
import Icon from "@/components/Icon";
import Ladder, { countdown } from "@/components/Ladder";
import { NeedMe, PageHead } from "@/components/Page";
import { useNet } from "@/lib/net";
import { MemberState, POOL_STATE_NAME, PoolState } from "@/lib/types";

const FILTERS = ["Open", "Closing", "Done", "All"] as const;

export default function Market() {
  const { snap, poolMeta, me, stage } = useNet();
  const [f, setF] = useState<(typeof FILTERS)[number]>("Open");

  const pools = useMemo(
    () =>
      snap.pools
        .filter((p) => {
          if (f === "All") return true;
          if (f === "Open") return p.state === PoolState.Open;
          if (f === "Closing") return p.state === PoolState.Closing;
          return p.state === PoolState.Succeeded || p.state === PoolState.Failed;
        })
        .sort((a, b) => a.deadline - b.deadline),
    [snap.pools, f],
  );

  return (
    <>
      <PageHead
        title="Market"
        lede="Suppliers sell at public price tiers. Shops join with a private order size. Only the tier reached becomes public, never the total, and each order becomes an encrypted invoice."
        right={
          stage === "ready" && (
            <Link className="btn red" href="/market/new">
              Open a pool
            </Link>
          )
        }
      />
      <NeedMe why="see the market">
        <div className="chips" role="group" aria-label="Filter pools">
          {FILTERS.map((x) => (
            <button key={x} className="chip" aria-pressed={f === x} onClick={() => setF(x)}>
              {x}
            </button>
          ))}
        </div>
        {pools.length === 0 ? (
          <div className="empty">No {f === "All" ? "" : f.toLowerCase() + " "}pools. Open one if you sell in bulk.</div>
        ) : (
          <div className="grid-2">
            {pools.map((p) => {
              const meta = poolMeta[p.id];
              const left = countdown(p.deadline, snap.now);
              const mine = me ? p.memberState[me.toLowerCase()] === MemberState.Active : false;
              const st = POOL_STATE_NAME[p.state];
              return (
                <Link key={p.id} href={`/market/${p.id}`} className="panel bale">
                  <div className="top">
                    <div className="group">
                      <span className="tiny muted">Pool #{p.id}</span>
                      <h3>{meta?.product ?? `Pool #${p.id}`}</h3>
                      {meta?.unit && <span className="small muted">priced per {meta.unit}</span>}
                    </div>
                    <span className="row">
                      <span className={`pill ${st.toLowerCase()}`}>{st}</span>
                      <Icon name="right" />
                    </span>
                  </div>
                  <Who address={p.supplier} sub="supplier" size="s" />
                  <Ladder pool={p} unit={meta?.unit ?? "unit"} />
                  <div className="row apart">
                    <span className="fog">Total is private</span>
                    <span className="small muted">
                      {p.activeMembers} {p.activeMembers === 1 ? "buyer" : "buyers"}
                      {mine ? ", including you" : ""},{" "}
                      <span className="clock">{p.state === PoolState.Open ? (left ? `closes in ${left}` : "deadline passed") : st.toLowerCase()}</span>
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </NeedMe>
    </>
  );
}
