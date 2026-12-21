"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import KnotMark from "./KnotMark";

/**
 * Navigation is a loop. Each page is a bead on a ring; the red thread runs from the top of
 * the ring to where you are, and closes into a full loop on the home page.
 * Desktop: a small ring in the corner. Phone and tablet: a knot button that opens the ring.
 */
export const STOPS = [
  { href: "/ledger", label: "Ledger", god: "Janus", match: ["/ledger", "/invoice"] },
  { href: "/market", label: "Market", god: "Mercury", match: ["/market"] },
  { href: "/concord", label: "Clearing", god: "Concordia", match: ["/concord"] },
  { href: "/settle", label: "Pay", god: "Moneta", match: ["/settle"] },
  { href: "/onboard", label: "Your firm", god: "Portunus", match: ["/onboard"] },
  { href: "/privacy", label: "Privacy", god: "Tacita", match: ["/privacy"] },
];

const R = 42; // % of the box
const C = 2 * Math.PI * 42; // circumference in the 100x100 svg box

export default function LoomNav() {
  const path = usePathname() || "/";
  const [open, setOpen] = useState(false);
  const firstStop = useRef<HTMLAnchorElement>(null);
  const idx = STOPS.findIndex((s) => s.match.some((m) => path === m || path.startsWith(m + "/")));
  const frac = idx < 0 ? 1 : idx / STOPS.length;
  const here = idx < 0 ? { label: "Home", god: "the loop" } : STOPS[idx];

  // close the sheet when the page changes (reset during render, not in an effect)
  const [seenPath, setSeenPath] = useState(path);
  if (seenPath !== path) {
    setSeenPath(path);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    firstStop.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);

  return (
    <nav className={`ringnav ${open ? "open" : ""}`} aria-label="Main">
      <button className="toggle" aria-expanded={open} aria-controls="ring-sheet" onClick={() => setOpen((o) => !o)}>
        <KnotMark size={40} />
        <span className="sr-only">{open ? "Close the menu" : "Open the menu"}</span>
      </button>
      <div id="ring-sheet" className="sheet" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
        <div className="sheet-inner">
          <svg className="ring" viewBox="0 0 100 100" aria-hidden="true">
            <circle className="track" cx="50" cy="50" r="42" />
            <circle
              className="run"
              cx="50"
              cy="50"
              r="42"
              transform="rotate(-90 50 50)"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - frac)}
            />
          </svg>
          <Link href="/" className="hub" aria-label="Netting home" aria-current={idx < 0 ? "page" : undefined}>
            <KnotMark />
          </Link>
          {STOPS.map((s, i) => {
            const a = -Math.PI / 2 + (i / STOPS.length) * Math.PI * 2;
            return (
              <Link
                key={s.href}
                ref={i === 0 ? firstStop : undefined}
                href={s.href}
                className="stop"
                aria-current={i === idx ? "page" : undefined}
                style={{ left: `${50 + R * Math.cos(a)}%`, top: `${50 + R * Math.sin(a)}%` }}
              >
                <i aria-hidden="true" />
                <span className="tag">
                  {s.label}
                  <small>{s.god}</small>
                </span>
              </Link>
            );
          })}
        </div>
      </div>
      <div className="here" aria-hidden="true">
        {here.label} · {here.god}
      </div>
    </nav>
  );
}
