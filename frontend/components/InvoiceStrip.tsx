"use client";

import Link from "next/link";
import type { Invoice } from "@/lib/types";
import { STATUS_NAME } from "@/lib/types";
import { dateOf, money, relDays } from "@/lib/format";
import { useNet } from "@/lib/net";
import { Who } from "./Bead";
import Icon from "./Icon";
import Sealed from "./Sealed";

export default function InvoiceStrip({ inv, side }: { inv: Invoice; side: "recv" | "pay" }) {
  const { amounts, snap } = useNet();
  const a = amounts[inv.id];
  const other = side === "recv" ? inv.debtor : inv.creditor;
  const pct = a && a.original > 0n ? Number((a.outstanding * 1000n) / a.original) / 10 : null;
  const st = STATUS_NAME[inv.status];
  const clears = snap.cycles.filter((c) => c.ids.includes(inv.id)).length;
  // the whole row is one link, so the amount in it gets a `format`: that way it is not a button of its own
  return (
    <Link href={`/invoice/${inv.id}`} className="strip">
      <span className="tiny muted">#{inv.id}</span>
      <div className="group">
        <Who address={other} size="s" />
        <div className="meta">
          <span className={`pill ${st.toLowerCase()}`}>{st}</span>
          <span>due {dateOf(inv.dueDate)} ({relDays(inv.dueDate, snap.now)})</span>
          {inv.poolId > 0 && <span>from pool #{inv.poolId}</span>}
          {clears > 0 && <span>cleared in {clears} loop{clears > 1 ? "s" : ""}</span>}
        </div>
      </div>
      <div className="right">
        <Sealed value={a?.outstanding} format={(v) => money(v)} />
        <span className="tiny muted">{a ? `left of ${money(a.original, true)}` : "outstanding"}</span>
      </div>
      <Icon name="right" />
      <div className="yarn" aria-hidden="true">
        <i style={{ width: pct === null ? "100%" : `${pct}%`, opacity: pct === null ? 0.25 : 1 }} />
      </div>
    </Link>
  );
}
