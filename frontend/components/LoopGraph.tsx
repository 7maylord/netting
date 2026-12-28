"use client";

import { useMemo } from "react";
import { initialsOf, toneOf } from "./Bead";
import { useNet } from "@/lib/net";
import { InvoiceStatus, type Invoice } from "@/lib/types";

type Point = { x: number; y: number };
const C = 300; // the middle, where I am
const PAIRS = 24; // other firms' wallets to draw at most
const at = (r: number, turn: number): Point => ({ x: C + r * Math.sin(turn * 2 * Math.PI), y: C - r * Math.cos(turn * 2 * Math.PI) });

/** A line from a to b that bends to the left of travel, so A to B and B to A stay apart. */
function thread(a: Point, b: Point, bend: number, gapA: number, gapB: number) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const q = { x: (a.x + b.x) / 2 - dy * bend, y: (a.y + b.y) / 2 + dx * bend };
  const pull = (p: Point, r: number) => {
    const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    return `${p.x + ((q.x - p.x) / l) * r} ${p.y + ((q.y - p.y) / l) * r}`;
  };
  return `M${pull(a, gapA)} Q${q.x} ${q.y} ${pull(b, gapB)}`;
}

/**
 * Open invoices as this firm sees them: its partners by name, one thread for each invoice (from who
 * owes to who is owed), and around them every other invoice, which is two wallets and no names.
 */
export default function LoopGraph() {
  const { snap, nameOf, me } = useNet();
  const { mine, partners, others } = useMemo(() => {
    const active = snap.invoices.filter((i) => i.status === InvoiceStatus.Active);
    const mine = active.filter((i) => i.mine);
    return { mine, partners: [...new Set(mine.map(partnerOf))].sort(), others: active.filter((i) => !i.mine) };
  }, [snap.invoices]);

  if (!mine.length && !others.length) return <div className="empty">No open invoices yet, so there is nothing to clear.</div>;

  const place = (f: string) => at(170, 0.25 + partners.indexOf(f) / partners.length); // two partners: one on each side
  const center = { x: C, y: C };
  const drawn: Record<string, number> = {};
  const times = (id: number) => snap.cycles.filter((c) => c.ids.includes(id)).length;
  const firm = (f: string, p: Point, isMe = false) => {
    const name = nameOf(f);
    return (
      <g key={f} className={`n ${isMe ? "me" : ""}`}>
        <circle className="core" cx={p.x} cy={p.y} r={isMe ? 28 : 22} fill={toneOf(f)} />
        <text className="c" x={p.x} y={p.y} dominantBaseline="central">
          {isMe ? "You" : initialsOf(name)}
        </text>
        {!isMe && (
          <text x={p.x} y={p.y + (p.y > C - 1 ? 42 : -32)}>
            {name.length > 18 ? name.slice(0, 17) + "…" : name}
          </text>
        )}
      </g>
    );
  };

  return (
    <div className="graph">
      <svg viewBox="0 0 600 600" role="img" aria-label={`${mine.length} open invoices between you and ${partners.length} firms, and ${others.length} between other firms, whose names are hidden.`}>
        <defs>
          <marker id="ga" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0 0 L10 5 L0 10 z" fill="context-stroke" />
          </marker>
        </defs>
        {others.slice(0, PAIRS).map((i, n, all) => {
          const turn = (n + 0.5) / all.length;
          const [a, b] = [at(272, turn - 0.011), at(272, turn + 0.011)];
          return (
            <g key={i.id} className="other">
              <title>#{i.id}: between two other firms</title>
              <path d={thread(a, b, -0.35, 6, 6)} />
              <circle cx={a.x} cy={a.y} r={5} />
              <circle cx={b.x} cy={b.y} r={5} />
            </g>
          );
        })}
        {mine.map((i) => {
          const f = partnerOf(i);
          const owed = i.mine === "creditor";
          const way = `${f}:${owed}`;
          drawn[way] = (drawn[way] ?? 0) + 1;
          const bend = 0.12 + (drawn[way] - 1) * 0.16;
          const loops = times(i.id);
          return (
            <path
              key={`${i.id}:${loops}` /* a new loop plays the animation again */}
              className={`e ${loops ? "zap" : i.clears.creditor && i.clears.debtor ? "ok" : "no"}`}
              d={owed ? thread(place(f), center, bend, 26, 36) : thread(center, place(f), bend, 32, 30)}
              markerEnd="url(#ga)"
            >
              <title>
                #{i.id}: {owed ? `${nameOf(f)} owes you` : `you owe ${nameOf(f)}`}
              </title>
            </path>
          );
        })}
        {partners.map((f) => firm(f, place(f)))}
        {me && firm(me, center, true)}
      </svg>
      <div className="legend" aria-hidden="true">
        <span>
          <i /> loops can go through it
        </span>
        <span>
          <i className="no" /> one side keeps clearing off
        </span>
        <span>
          <i className="done" /> went through a loop
        </span>
        {others.length > 0 && (
          <span>
            <i className="other" /> {others.length} between other firms
          </span>
        )}
      </div>
    </div>
  );
}

const partnerOf = (i: Invoice) => (i.mine === "creditor" ? i.debtor : i.creditor).toLowerCase();
