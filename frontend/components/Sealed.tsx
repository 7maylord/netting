"use client";

import { naira } from "@/lib/format";

/**
 * An encrypted amount. Sealed, it is dyed over with an adire pattern.
 * When the owner decrypts it, the dye washes off from left to right.
 */
export default function Sealed({
  value,
  size,
  label = "sealed",
  format = (v: bigint) => naira(v),
}: {
  value?: bigint | null;
  size?: "big" | "mid";
  label?: string;
  format?: (v: bigint) => string;
}) {
  const open = value !== undefined && value !== null;
  return (
    <span className={`sealed ${size ?? ""} ${open ? "open" : ""}`} aria-label={open ? format(value) : `Encrypted amount, ${label}`}>
      <span className="dye" aria-hidden="true" />
      <span className="lock" aria-hidden="true">{label}</span>
      <span className="val" aria-hidden={!open}>{open ? format(value) : "₦00,000"}</span>
    </span>
  );
}
