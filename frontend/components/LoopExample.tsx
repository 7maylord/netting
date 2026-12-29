"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { DEBTS, type Firm, LEAST } from "@/lib/example";
import { money } from "@/lib/format";
import { useFx } from "@/lib/fx";
import Decode from "./Decode";
import Example from "./Example";

/**
 * The debts on the landing page that go in a circle: three firms, before and after clearing.
 * Drag from one firm through the others and back to clear the loop; the buttons do the same.
 */
const FIRMS: Record<Firm, { trade: string; x: number; y: number; tone: string }> = {
  Chidi: { trade: "Shop", x: 280, y: 74, tone: "#D2452E" },
  Ada: { trade: "Rice importer", x: 468, y: 330, tone: "#E0A33B" },
  Musa: { trade: "Trucking", x: 92, y: 330, tone: "#7FA7D9" },
};
type Point = { x: number; y: number };
const NAMES = Object.keys(FIRMS) as Firm[];
const firmAt = (p: Point) => NAMES.find((n) => Math.hypot(FIRMS[n].x - p.x, FIRMS[n].y - p.y) < 50);

function line(a: Firm, b: Firm) {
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
  const [visited, setVisited] = useState<Firm[]>([]);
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
  const start = (n: Firm, e: PointerEvent) => {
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
  const left = (owed: bigint) => (after ? owed - LEAST : owed);
  return (
    <Example
      title="Clear debts"
      text={
        <>
          Three firms owe each other. <b>{money(LEAST * BigInt(DEBTS.length), true)}</b> of that cancels out.
        </>
      }
      states={[
        { label: "Before", on: !after, show: () => show(false) },
        { label: "After", on: after, show: () => show(true) },
      ]}
      hint={after ? `Cleared. Every invoice went down by ${money(LEAST, true)}, and no money moved.` : "Drag from one firm through the others and back to clear the loop."}
    >
      <svg ref={svg} viewBox="0 0 560 420" onPointerMove={drag} onPointerUp={drop} onPointerCancel={drop} role="img" aria-label={DEBTS.map((i) => `${i.from} owes ${i.to} ${money(left(i.owed), true)}`).join(". ")}>
        <defs>
          <marker id="tip" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="20" markerHeight="20" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0 0 L10 5 L0 10 z" fill="#D2452E" />
          </marker>
        </defs>
        {DEBTS.map((i) => {
          const l = line(i.from, i.to), v = left(i.owed), gone = v === 0n;
          return (
            <g key={i.from}>
              <line {...{ x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2 }} className={gone ? "gone" : ""} strokeWidth={gone ? 2 : 2 + Number((v * 10n) / DEBTS[0].owed)} markerEnd={gone ? undefined : "url(#tip)"} />
              <rect className="plate" x={l.mx - 65} y={l.my - 17} width={130} height={34} rx={8} />
              <text className="amount" x={l.mx} y={l.my + 7}>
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
              <text className="sub" x={f.x} y={f.y + 78}>
                {f.trade}
              </text>
            )}
            {f.y < 200 && (
              <text className="sub" x={f.x + 40} y={f.y + 7} style={{ textAnchor: "start" }}>
                {f.trade}
              </text>
            )}
          </g>
        ))}
      </svg>
    </Example>
  );
}
