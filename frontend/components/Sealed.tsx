"use client";

import { money } from "@/lib/format";
import { curSign, toggleCurrency, useFx } from "@/lib/fx";
import Decode from "./Decode";
import Icon from "./Icon";

/**
 * An encrypted amount. Sealed, it is dyed over with an adire pattern.
 * When the owner decrypts it, the dye washes off from left to right and the figure decodes.
 * A money amount (no `format`) can be clicked to show it in USDC or naira, at the live rate.
 */
export default function Sealed({
  value,
  size,
  label = "encrypted",
  format,
}: {
  value?: bigint | null;
  size?: "big" | "mid";
  label?: string;
  format?: (v: bigint) => string;
}) {
  const fx = useFx(); // re-render when the shown currency or the rate changes
  const open = value !== undefined && value !== null;
  const text = open ? (format ?? ((v: bigint) => money(v)))(value) : "";
  const toggles = open && !format && fx.ngnPerUsd !== null;
  const other = fx.shown === "USD" ? "naira" : "USDC";
  return (
    <span
      className={`sealed ${size ?? ""} ${open ? "open" : ""}`}
      aria-label={open ? text + (toggles ? `. Activate to show in ${other}` : "") : `Encrypted amount, ${label}`}
      {...(toggles && {
        role: "button",
        tabIndex: 0,
        title: `Show in ${other}`,
        onClick: toggleCurrency,
        onKeyDown: (e: React.KeyboardEvent) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), toggleCurrency()),
      })}
    >
      <span className="dye" aria-hidden="true" />
      <span className="lock" aria-hidden="true">
        <Icon name="lock" />
        {label}
      </span>
      <span className="val" aria-hidden={!open}>{open ? <Decode text={text} /> : `${curSign()}00,000`}</span>
    </span>
  );
}
