"use client";

import { useMemo } from "react";
import { toneOf, initialsOf } from "./Bead";
import { useNet } from "@/lib/net";
import type { Invoice } from "@/lib/types";
import { InvoiceStatus } from "@/lib/types";

/**
 * The public graph: firms round a circle, one thread per active invoice (debtor -> creditor).
 * No amounts anywhere. Red threads join two firms that accept each other for clearing; dashed ones
 * do not. A loop also needs every firm in it to accept every other (see lib/graph.ts).
 */
export default function LoopGraph({ selected, zapped, onPick }: { selected: number[]; zapped: number[]; onPick?: (firm: string) => void }) {
  const { snap, nameOf, me } = useNet();
  const active = useMemo(() => snap.invoices.filter((i) => i.status === InvoiceStatus.Active), [snap.invoices]);
  const firms = useMemo(() => {
    const s = new Set<string>();
    active.forEach((i) => (s.add(i.debtor.toLowerCase()), s.add(i.creditor.toLowerCase())));
    Object.keys(snap.trust).forEach((f) => snap.trust[f].length && s.add(f));
    return [...s].sort();
  }, [active, snap.trust]);

  const R = 220, C = 300;
  const pos = useMemo(() => {
    const m: Record<string, { x: number; y: number }> = {};
    firms.forEach((f, i) => {
      const a = -Math.PI / 2 + (i / Math.max(1, firms.length)) * Math.PI * 2;
      m[f] = { x: C + R * Math.cos(a), y: C + R * Math.sin(a) };
    });
    return m;
  }, [firms]);

  // parallel invoices between the same pair bend apart
  const bends = useMemo(() => {
    const count: Record<string, number> = {};
    const out: Record<number, number> = {};
    active.forEach((i) => {
      const k = [i.debtor, i.creditor].map((x) => x.toLowerCase()).sort().join("-");
      count[k] = (count[k] ?? 0) + 1;
      out[i.id] = count[k];
    });
    return out;
  }, [active]);

  const path = (i: Invoice) => {
    const a = pos[i.debtor.toLowerCase()], b = pos[i.creditor.toLowerCase()];
    if (!a || !b) return "";
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const k = 0.18 + (bends[i.id] - 1) * 0.14; // bend to the left of travel, so A->B and B->A separate
    const qx = mx - (dy / len) * len * k, qy = my + (dx / len) * len * k;
    const pull = (p: { x: number; y: number }, r: number) => {
      const ux = qx - p.x, uy = qy - p.y;
      const l = Math.hypot(ux, uy) || 1;
      return { x: p.x + (ux / l) * r, y: p.y + (uy / l) * r };
    };
    const s = pull(a, 30), e = pull(b, 34);
    return `M${s.x} ${s.y} Q${qx} ${qy} ${e.x} ${e.y}`;
  };

  if (!firms.length) return <div className="empty">No active invoices yet, so there is nothing to clear.</div>;

  return (
    <div className="graph">
      <svg viewBox="0 0 600 600" role="img" aria-label={`Public debt graph: ${firms.length} firms, ${active.length} active invoices. Amounts are not shown.`}>
        <defs>
          <marker id="ga" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0 0 L10 5 L0 10 z" fill="context-stroke" />
          </marker>
        </defs>
        <circle cx={C} cy={C} r={R} fill="none" stroke="rgba(239,232,218,0.06)" strokeDasharray="2 6" />
        {active.map((i) => {
          const [d, c] = [i.debtor.toLowerCase(), i.creditor.toLowerCase()];
          const ok = snap.trust[d]?.includes(c) && snap.trust[c]?.includes(d);
          const cls = ["e", ok ? "ok" : "no", selected.includes(i.id) ? "sel" : "", zapped.includes(i.id) ? "zap" : ""].join(" ");
          return (
            <path key={i.id} className={cls} d={path(i)} markerEnd="url(#ga)">
              <title>
                #{i.id}: {nameOf(i.debtor)} owes {nameOf(i.creditor)}
              </title>
            </path>
          );
        })}
        {firms.map((f) => {
          const p = pos[f];
          const on = (snap.trust[f]?.length ?? 0) > 0;
          const isMe = me?.toLowerCase() === f;
          const name = nameOf(f);
          const below = p.y > C;
          return (
            <g key={f} className={`n ${isMe ? "me" : ""}`} onClick={() => onPick?.(f)} data-knot>
              <circle className="ring" cx={p.x} cy={p.y} r={30} stroke={on ? "var(--moss)" : "rgba(239,232,218,0.3)"} />
              <circle className="core" cx={p.x} cy={p.y} r={22} fill={toneOf(f)} />
              <text className="c" x={p.x} y={p.y + 4}>
                {initialsOf(name)}
              </text>
              <text x={p.x} y={p.y + (below ? 50 : -38)}>
                {name.length > 18 ? name.slice(0, 17) + "…" : name}
                {isMe ? " (you)" : ""}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="legend" aria-hidden="true">
        <span>
          <i /> can be cleared
        </span>
        <span>
          <i className="no" /> a firm has clearing off
        </span>
        <span>green ring = clearing on</span>
      </div>
    </div>
  );
}
