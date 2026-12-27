"use client";

import { useMemo, useState } from "react";
import type { Address } from "viem";
import { same } from "@/lib/format";
import { useNet } from "@/lib/net";
import { Bead } from "./Bead";

const SHOWN = 12;

/** Choose a firm. Only firms with an account can be billed or shown an invoice, because their wallets come from its key. */
export default function FirmPicker({ value, onChange, exclude = [], label }: { value: Address | null; onChange: (a: Address | null) => void; exclude?: string[]; label: string }) {
  const { snap, me, nameOf } = useNet();
  const [search, setSearch] = useState("");
  const firms = useMemo(() => {
    const partners = new Set(snap.invoices.flatMap((i) => (i.mine ? [i.creditor.toLowerCase(), i.debtor.toLowerCase()] : [])));
    const rank = (a: string) => (partners.has(a.toLowerCase()) ? 0 : 1); // firms I trade with come first
    return snap.accounts
      .filter((a) => !same(a, me ?? "") && !exclude.some((x) => same(a, x)))
      .sort((a, b) => rank(a) - rank(b) || nameOf(a).localeCompare(nameOf(b)));
  }, [snap.accounts, snap.invoices, me, exclude, nameOf]);
  const q = search.trim().toLowerCase();
  const found = firms.filter((a) => nameOf(a).toLowerCase().includes(q) || a.toLowerCase().includes(q));

  return (
    <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="hint" style={{ marginBottom: 8 }}>
        {label}
      </legend>
      {firms.length > 6 && (
        <input className="input" type="search" placeholder="Search by name or wallet address" value={search} spellCheck={false} onChange={(e) => setSearch(e.target.value)} style={{ marginBottom: 10 }} aria-label="Search firms" />
      )}
      <div className="members" role="radiogroup" aria-label={label}>
        {found.slice(0, SHOWN).map((a) => {
          const on = same(a, value ?? "");
          return (
            <button key={a} type="button" role="radio" aria-checked={on} className="member" style={on ? { background: "var(--cotton)", color: "var(--ink)" } : undefined} onClick={() => onChange(on ? null : a)}>
              <Bead address={a} size="s" />
              {nameOf(a)}
            </button>
          );
        })}
      </div>
      {found.length === 0 && <span className="small muted">{firms.length ? "No firm with an account matches that." : "No other firm has an account yet. Ask yours to open one."}</span>}
      {found.length > SHOWN && <span className="small muted">{found.length - SHOWN} more. Search to find them.</span>}
    </fieldset>
  );
}
