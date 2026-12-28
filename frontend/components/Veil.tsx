"use client";

import { useState } from "react";
import Sealed from "./Sealed";

const M = 1_000_000n;
const SEATS = [
  { key: "chidi", label: "Chidi (owes Ada)" },
  { key: "ada", label: "Ada (supplier)" },
  { key: "musa", label: "Musa (in the loop)" },
  { key: "stranger", label: "A stranger" },
  { key: "bot", label: "The clearing bot" },
] as const;
type Seat = (typeof SEATS)[number]["key"];

const WALLETS = "0x5e…a1 → 0x2b…07";
const ROWS: { what: string; value: bigint | string | Record<Seat, string>; who: Seat[] | "all" | "none"; note: string; fmt?: (v: bigint) => string }[] = [
  { what: "Chidi's invoice to Ada", value: 4_000_000n * M, who: ["chidi", "ada"], note: "Only the two firms on the invoice." },
  {
    what: "Chidi's order in the rice pool",
    value: 400n,
    who: ["chidi", "ada"],
    note: "Ada sees it only after the pool succeeds, because she must deliver.",
    fmt: (v) => `${v} bags`,
  },
  { what: "Pool total", value: 1050n, who: "none", note: "Nobody. Not even Ada.", fmt: (v) => `${v} bags` },
  { what: "Tier reached", value: "1,000-bag price", who: "all", note: "Made public when the pool closes." },
  {
    what: "Who owes whom",
    value: { chidi: "Chidi → Ada", ada: "Chidi → Ada", musa: "Chidi → Ada", stranger: WALLETS, bot: "Code 71 → code 35" },
    who: "all",
    note: "Musa can work it out, as the third firm in their loop. Everyone else sees two wallets, and the bot two code numbers.",
  },
  { what: "Chidi's payment to Ada", value: 1_500_000n * M, who: ["chidi", "ada"], note: "Everyone else sees that an invoice was paid, not by whom or how much." },
];

/** Choose a seat; each row is either readable from that seat or stays dyed over. */
export default function Veil() {
  const [seat, setSeat] = useState<Seat>("chidi");
  return (
    <div className="veil">
      <div className="chips" role="group" aria-label="Choose who is looking">
        {SEATS.map((s) => (
          <button key={s.key} className="chip" aria-pressed={seat === s.key} onClick={() => setSeat(s.key)}>
            {s.label}
          </button>
        ))}
      </div>
      <div className="veil-table">
        {ROWS.map((r) => {
          const can = r.who === "all" || (r.who !== "none" && r.who.includes(seat));
          const text = typeof r.value === "object" ? r.value[seat] : r.value;
          return (
            <div className="veil-row" key={r.what}>
              <div>
                <div>{r.what}</div>
                <div className="note">{r.note}</div>
              </div>
              <div>
                {typeof r.value === "bigint" ? (
                  <Sealed value={can ? r.value : null} format={r.fmt} label={r.who === "none" ? "nobody" : "encrypted"} />
                ) : (
                  <span className={text === WALLETS ? "mono" : undefined}>{text}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
