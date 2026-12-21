"use client";

import { useMemo, useState } from "react";
import { isAddress, type Address } from "viem";
import { useNet } from "@/lib/net";
import { Bead } from "./Bead";

/** Choose a counterparty: firms in the directory as beads, or paste any address. */
export default function FirmPicker({ value, onChange, exclude = [], label }: { value: Address | null; onChange: (a: Address | null) => void; exclude?: string[]; label: string }) {
  const { firms, snap, me } = useNet();
  const [custom, setCustom] = useState("");
  const list = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    const add = (a: string) => {
      const k = a.toLowerCase();
      if (seen.has(k) || k === me?.toLowerCase() || exclude.some((x) => x.toLowerCase() === k)) return;
      seen.add(k);
      out.push(k);
    };
    Object.keys(firms).forEach(add);
    snap.invoices.forEach((i) => (add(i.creditor), add(i.debtor)));
    return out;
  }, [firms, snap.invoices, me, exclude]);

  return (
    <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="hint" style={{ marginBottom: 8 }}>
        {label}
      </legend>
      <div className="members" role="radiogroup">
        {list.map((a) => {
          const on = value?.toLowerCase() === a;
          return (
            <button
              key={a}
              type="button"
              role="radio"
              aria-checked={on}
              className="member"
              style={on ? { background: "var(--cotton)", color: "var(--ink)" } : undefined}
              onClick={() => {
                setCustom("");
                onChange(a as Address);
              }}
            >
              <Bead address={a} size="s" />
              {firms[a]?.name ?? `${a.slice(0, 6)}…${a.slice(-4)}`}
            </button>
          );
        })}
      </div>
      <input
        className="input"
        placeholder="Or paste a wallet address (0x…)"
        value={custom}
        spellCheck={false}
        onChange={(e) => {
          const v = e.target.value.trim();
          setCustom(v);
          onChange(isAddress(v, { strict: false }) ? (v.toLowerCase() as Address) : null);
        }}
        style={{ marginTop: 10 }}
        aria-label="Counterparty wallet address"
      />
      {custom && !isAddress(custom, { strict: false }) && <span className="err">That is not a wallet address.</span>}
    </fieldset>
  );
}
