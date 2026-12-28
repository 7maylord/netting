"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { money } from "@/lib/format";
import { useFx } from "@/lib/fx";
import Decode from "./Decode";

/**
 * The worked example on the landing page: three firms, three invoices, before and after clearing.
 * Drag from one firm through the others and back to clear the loop; the buttons do the same.
 */
const M = 1_000_000n * 1_000_000n; // 1m in base units
const FIRMS = {
  Chidi: { trade: "Shop", x: 280, y: 74, tone: "#D2452E" },
  Ada: { trade: "Rice importer", x: 468, y: 330, tone: "#E0A33B" },
  Musa: { trade: "Trucking", x: 92, y: 330, tone: "#7FA7D9" },
};
type Name = keyof typeof FIRMS;
type Point = { x: number; y: number };
const NAMES = Object.keys(FIRMS) as Name[];
const firmAt = (p: Point) => NAMES.find((n) => Math.hypot(FIRMS[n].x - p.x, FIRMS[n].y - p.y) < 50);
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
  const svg = useRef<SVGSVGElement>(null);
  const [visited, setVisited] = useState<Name[]>([]);
  const [tip, setTip] = useState<Point | null>(null);

  // A touch on a firm is a drag; anywhere else it scrolls the page. CSS touch-action does nothing on
  // shapes inside an svg, and React's own touch handlers cannot call preventDefault.
  useEffect(() => {
    const el = svg.current!;
    const claim = (e: TouchEvent) => (e.target as Element).closest(".firm") && e.preventDefault();
    el.addEventListener("touchstart", claim, { passive: false });
    return () => el.removeEventListener("touchstart", claim);
  }, []);

  const show = (cleared: boolean) => {
    setAfter(cleared);
    setVisited([]);
    setTip(null);
  };
  const start = (n: Name, e: PointerEvent) => {
    if (after) return;
    svg.current?.setPointerCapture(e.pointerId);
    setVisited([n]);
    setTip(FIRMS[n]);
  };
  const drag = (e: PointerEvent) => {
    if (!visited.length) return;
    const r = svg.current!.getBoundingClientRect();
    const p = { x: ((e.clientX - r.left) / r.width) * 560, y: ((e.clientY - r.top) / r.height) * 420 };
    const n = firmAt(p);
    if (n && n === visited[0] && visited.length === NAMES.length) return show(true);
    setTip(p);
    if (n && !visited.includes(n)) setVisited([...visited, n]);
  };
  const drop = () => visited.length > 0 && show(false);
  const left = (owed: bigint) => (after ? owed - MIN : owed);
  return (
    <div className="example panel">
      <div className="example-graph">
        <div className="chips" role="group" aria-label="Show the example">
          <button className="chip" aria-pressed={!after} onClick={() => show(false)}>
            Before clearing
          </button>
          <button className="chip" aria-pressed={after} onClick={() => show(true)}>
            After clearing
          </button>
        </div>
        <svg ref={svg} viewBox="0 0 560 420" onPointerMove={drag} onPointerUp={drop} onPointerCancel={drop} role="img" aria-label={INVOICES.map((i) => `${i.from} owes ${i.to} ${money(left(i.owed), true)}`).join(". ")}>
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
                  <Decode text={gone ? "Cleared" : money(v, true)} />
                </text>
              </g>
            );
          })}
          {visited.length > 0 && tip && <polyline className="trace" points={[...visited.map((n) => FIRMS[n]), tip].map((p) => `${p.x},${p.y}`).join(" ")} />}
          {NAMES.map((name) => ({ name, ...FIRMS[name] })).map(({ name, ...f }) => (
            <g key={name} className={`${after ? "" : "firm"} ${visited.includes(name) ? "lit" : ""}`} onPointerDown={(e) => start(name, e)}>
              <circle className="halo" cx={f.x} cy={f.y} r={36} />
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
        <p className="example-hint muted" aria-live="polite">
          {after ? `Cleared. Every invoice went down by ${money(MIN, true)}, and no money moved.` : "Drag from one firm through the others and back to clear the loop."}
        </p>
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
