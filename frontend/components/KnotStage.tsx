"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { naira } from "@/lib/format";

/**
 * The hero. Three firms owe each other in a loop. Trace the loop with your finger or
 * pointer (or press the button); when it closes, the smallest debt is taken off every
 * invoice: the thinnest thread snaps, the others get thinner, and no money moves.
 * Hover or tap a firm to see only what that firm can decrypt.
 */
const M = 1_000_000n * 1_000_000n; // ₦1m in base units

type Node = { key: string; name: string; trade: string; x: number; y: number; tone: string };
const NODES: Node[] = [
  { key: "chidi", name: "Chidi", trade: "shop", x: 300, y: 92, tone: "#D2452E" },
  { key: "ada", name: "Ada", trade: "rice importer", x: 506, y: 448, tone: "#E0A33B" },
  { key: "musa", name: "Musa", trade: "trucking", x: 94, y: 448, tone: "#7FA7D9" },
];
// debtor -> creditor
const EDGES = [
  { from: "chidi", to: "ada", amount: 4n * M },
  { from: "ada", to: "musa", amount: 3n * M },
  { from: "musa", to: "chidi", amount: (5n * M) / 2n },
];
const MIN = EDGES.reduce((m, e) => (e.amount < m ? e.amount : m), EDGES[0].amount);
const node = (k: string) => NODES.find((n) => n.key === k)!;

function curve(a: Node, b: Node) {
  // bow each thread outward from the centre
  const cx = 300, cy = 330;
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const dx = mx - cx, dy = my - cy;
  const len = Math.hypot(dx, dy) || 1;
  const qx = mx + (dx / len) * 70, qy = my + (dy / len) * 70;
  const pull = (p: Node, r: number) => {
    const ux = qx - p.x, uy = qy - p.y;
    const l = Math.hypot(ux, uy) || 1;
    return { x: p.x + (ux / l) * r, y: p.y + (uy / l) * r };
  };
  const s = pull(a, 40), e = pull(b, 46);
  return { d: `M${s.x} ${s.y} Q${qx} ${qy} ${e.x} ${e.y}`, lx: (mx + qx) / 2, ly: (my + qy) / 2 };
}
const width = (v: bigint) => (v === 0n ? 0 : 3 + Number((v * 100n) / (4n * M)) / 9);

export default function KnotStage({ onCleared }: { onCleared?: () => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [visited, setVisited] = useState<string[]>([]);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [cleared, setCleared] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const [auto, setAuto] = useState<number | null>(null);
  const reduce = useRef(false);

  useEffect(() => {
    reduce.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  const amounts = useMemo(() => EDGES.map((e) => (cleared ? e.amount - MIN : e.amount)), [cleared]);

  const toLocal = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 600, y: ((e.clientY - r.top) / r.height) * 600 };
  };
  const hit = (p: { x: number; y: number }) => NODES.find((n) => Math.hypot(n.x - p.x, n.y - p.y) < 52);

  const finish = useCallback(() => {
    setCleared(true);
    setVisited([]);
    setPointer(null);
    onCleared?.();
  }, [onCleared]);

  const down = (e: React.PointerEvent) => {
    if (cleared) return;
    const p = toLocal(e);
    const n = hit(p);
    if (!n) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setVisited([n.key]);
    setPointer(p);
  };
  const move = (e: React.PointerEvent) => {
    const p = toLocal(e);
    if (!visited.length) {
      if (e.pointerType === "mouse") setFocus(hit(p)?.key ?? null);
      return;
    }
    setPointer(p);
    const n = hit(p);
    if (!n) return;
    const last = visited[visited.length - 1];
    if (n.key === last) return;
    if (n.key === visited[0] && visited.length === NODES.length) {
      finish();
      return;
    }
    if (!visited.includes(n.key)) setVisited((v) => [...v, n.key]);
  };
  const up = () => {
    if (!cleared) {
      setVisited([]);
      setPointer(null);
    }
  };

  // "Close the loop for me": walk a dot round the loop, then clear
  useEffect(() => {
    if (auto === null) return;
    if (reduce.current) {
      finish();
      setAuto(null);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / 1600);
      setAuto(k);
      if (k < 1) raf = requestAnimationFrame(step);
      else {
        finish();
        setAuto(null);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto === null]);

  const autoDot = useMemo(() => {
    if (auto === null) return null;
    const seg = Math.min(2, Math.floor(auto * 3));
    const t = auto * 3 - seg;
    const a = node(EDGES[seg].from), b = node(EDGES[seg].to);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }, [auto]);

  const canSee = (i: number) => {
    if (!focus) return false;
    return EDGES[i].from === focus || EDGES[i].to === focus;
  };

  const tracePath = visited.length
    ? visited.map((k, i) => `${i ? "L" : "M"}${node(k).x} ${node(k).y}`).join(" ") + (pointer ? ` L${pointer.x} ${pointer.y}` : "")
    : "";

  return (
    <div className="stage">
      <svg
        ref={svg}
        viewBox="0 0 600 600"
        role="img"
        aria-label={
          cleared
            ? "The loop is cleared. Musa owes Chidi nothing, Chidi owes Ada 1.5 million naira, Ada owes Musa 0.5 million naira."
            : "Chidi owes Ada, Ada owes Musa, Musa owes Chidi. Trace the loop to clear it."
        }
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") setFocus(null);
        }}
      >
        <defs>
          <marker id="tip" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="22" markerHeight="22" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 z" fill="#D2452E" />
          </marker>
        </defs>

        {EDGES.map((e, i) => {
          const c = curve(node(e.from), node(e.to));
          const w = width(amounts[i]);
          return (
            <g key={i}>
              <path className="edge-shadow" d={c.d} strokeWidth={Math.max(2, w)} transform="translate(0 6)" opacity={amounts[i] === 0n ? 0 : 1} />
              <path
                className={`edge ${amounts[i] === 0n ? "gone" : ""}`}
                d={c.d}
                strokeWidth={Math.max(2, w)}
                strokeDasharray={amounts[i] === 0n ? "2 14" : undefined}
                markerEnd={amounts[i] === 0n ? undefined : "url(#tip)"}
              />
            </g>
          );
        })}

        {EDGES.map((e, i) => {
          const c = curve(node(e.from), node(e.to));
          const open = cleared || canSee(i);
          return (
            <g key={`l${i}`} transform={`translate(${c.lx} ${c.ly})`}>
              <rect className="amount-bg" x={-62} y={-17} width={124} height={34} rx={9} />
              {open ? (
                <text className="amount" y={5}>
                  {amounts[i] === 0n ? "paid off" : naira(amounts[i], true)}
                </text>
              ) : (
                <g>
                  <rect x={-54} y={-10} width={108} height={20} rx={5} fill="url(#adire)" />
                </g>
              )}
            </g>
          );
        })}
        <defs>
          <pattern id="adire" width="9" height="9" patternUnits="userSpaceOnUse">
            <rect width="9" height="9" fill="#2c3876" />
            <circle cx="4.5" cy="4.5" r="1.4" fill="rgba(239,232,218,0.45)" />
          </pattern>
        </defs>

        {tracePath && <path className="trace" d={tracePath} />}
        {autoDot && <circle cx={autoDot.x} cy={autoDot.y} r={9} fill="#E0A33B" />}

        {NODES.map((n) => {
          const lit = visited.includes(n.key) || focus === n.key;
          return (
            <g key={n.key} className={`node ${lit ? "lit" : ""}`} data-knot>
              <circle className="halo" cx={n.x} cy={n.y} r={lit ? 50 : 44} />
              <circle cx={n.x} cy={n.y} r={30} fill={n.tone} stroke="#0E1330" strokeWidth={5} />
              <circle cx={n.x - 9} cy={n.y - 10} r={8} fill="rgba(255,255,255,0.45)" />
              <text x={n.x} y={n.y + (n.y < 300 ? -62 : 70)}>{n.name}</text>
              <text className="sub" x={n.x} y={n.y + (n.y < 300 ? -44 : 90)}>
                {n.trade}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="stage-hint">
        {cleared ? "Cleared. Nobody paid. Nobody saw the others' books." : focus ? `What ${node(focus).name} can decrypt` : "Draw the loop: drag from one firm through the others and back"}
      </div>
      <div className="row" style={{ justifyContent: "center", marginTop: 6 }}>
        {cleared ? (
          <button className="btn ghost small" onClick={() => setCleared(false)}>
            Tie the loop again
          </button>
        ) : (
          <button className="btn ghost small" onClick={() => setAuto(0)} disabled={auto !== null}>
            Close the loop for me
          </button>
        )}
      </div>
    </div>
  );
}
