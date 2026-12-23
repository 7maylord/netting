"use client";

import { useState } from "react";
import { money } from "@/lib/format";
import { useFx } from "@/lib/fx";

/** The worked example on the landing page: three firms, three invoices, before and after clearing. */
const M = 1_000_000n * 1_000_000n; // 1m in base units
const FIRMS = {
  Chidi: { trade: "Shop", x: 280, y: 74, tone: "#D2452E" },
  Ada: { trade: "Rice importer", x: 468, y: 330, tone: "#E0A33B" },
  Musa: { trade: "Trucking", x: 92, y: 330, tone: "#7FA7D9" },
};
type Name = keyof typeof FIRMS;
const INVOICES: { from: Name; to: Name; owed: bigint }[] = [
  { from: "Chidi", to: "Ada", owed: 4n * M },
  { from: "Ada", to: "Musa", owed: 3n * M },
  { from: "Musa", to: "Chidi", owed: (5n * M) / 2n },
];
const MIN = INVOICES.reduce((m, i) => (i.owed < m ? i.owed : m), INVOICES[0].owed);
const total = (off: bigint) => INVOICES.reduce((t, i) => t + i.owed - off, 0n);

function line(a: Name, b: Name) {
  const p = FIRMS[a], q = FIRMS[b];
  const len = Math.hypot(q.x - p.x, q.y - p.y);
  const at = (d: number) => [p.x + ((q.x - p.x) * d) / len, p.y + ((q.y - p.y) * d) / len];
  const [[x1, y1], [x2, y2]] = [at(42), at(len - 50)];
  return { x1, y1, x2, y2, mx: (p.x + q.x) / 2, my: (p.y + q.y) / 2 };
}

export default function LoopExample() {
  useFx(); // re-render when the shown currency or the rate changes
  const [after, setAfter] = useState(false);
  const left = (owed: bigint) => (after ? owed - MIN : owed);
  return (
    <div className="example panel">
      <div className="example-graph">
        <div className="tabs" role="group" aria-label="Show the example">
          <button aria-pressed={!after} onClick={() => setAfter(false)}>
            Before clearing
          </button>
          <button aria-pressed={after} onClick={() => setAfter(true)}>
            After clearing
          </button>
        </div>
        <svg viewBox="0 0 560 420" role="img" aria-label={INVOICES.map((i) => `${i.from} owes ${i.to} ${money(left(i.owed), true)}`).join(". ")}>
          <defs>
            <marker id="tip" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="20" markerHeight="20" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0 0 L10 5 L0 10 z" fill="#D2452E" />
            </marker>
          </defs>
          {INVOICES.map((i) => {
            const l = line(i.from, i.to), v = left(i.owed), gone = v === 0n;
            return (
              <g key={i.from}>
                <line {...{ x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2 }} className={gone ? "gone" : ""} strokeWidth={gone ? 2 : 2 + Number((v * 10n) / (4n * M))} markerEnd={gone ? undefined : "url(#tip)"} />
                <rect x={l.mx - 52} y={l.my - 17} width={104} height={34} rx={8} />
                <text className="amount" x={l.mx} y={l.my + 6}>
                  {gone ? "Cleared" : money(v, true)}
                </text>
              </g>
            );
          })}
          {Object.entries(FIRMS).map(([name, f]) => (
            <g key={name}>
              <circle cx={f.x} cy={f.y} r={28} fill={f.tone} />
              <text x={f.x} y={f.y + (f.y < 200 ? -42 : 54)}>
                {name}
              </text>
              {f.y > 200 && (
                <text className="sub" x={f.x} y={f.y + 74}>
                  {f.trade}
                </text>
              )}
              {f.y < 200 && (
                <text className="sub" x={f.x + 40} y={f.y + 6} style={{ textAnchor: "start" }}>
                  {f.trade}
                </text>
              )}
            </g>
          ))}
        </svg>
      </div>
      <table className="figures-table">
        <caption>Example: three firms that owe each other</caption>
        <thead>
          <tr>
            <th scope="col">Invoice</th>
            <th scope="col">Before</th>
            <th scope="col">After</th>
          </tr>
        </thead>
        <tbody>
          {INVOICES.map((i) => (
            <tr key={i.from}>
              <th scope="row">
                {i.from} owes {i.to}
              </th>
              <td>{money(i.owed)}</td>
              <td>{money(i.owed - MIN)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Total to pay</th>
            <td>{money(total(0n))}</td>
            <td>{money(total(MIN))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
