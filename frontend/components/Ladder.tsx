"use client";

import type { Pool } from "@/lib/types";
import { money } from "@/lib/format";

/** The supplier's public price tiers. The pool total is never drawn: only the tier reached, after close. */
export default function Ladder({ pool, unit = "unit" }: { pool: Pool; unit?: string }) {
  const max = pool.tiers.reduce((m, t) => (t.minQty > m ? t.minQty : m), 1n);
  return (
    <div className="ladder" aria-label="Price tiers">
      {pool.tiers.map((t, i) => {
        const hit = pool.tierReached === i + 1;
        return (
          <div className={`rung ${hit ? "hit" : ""}`} key={i}>
            <span className="q">≥ {t.minQty.toLocaleString()}</span>
            <span className="bar">
              <i style={{ ["--w" as string]: `${Math.max(12, Number((t.minQty * 100n) / max))}%` }} />
            </span>
            <b className="mono small">
              {money(t.unitPrice)}
              <span className="muted"> /{unit}</span>
            </b>
          </div>
        );
      })}
    </div>
  );
}

export function countdown(deadline: number, now: number) {
  let s = deadline - now;
  if (s <= 0) return null;
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}
