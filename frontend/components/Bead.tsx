"use client";

import { demoFirm } from "@/lib/engine/demo";
import { useNet } from "@/lib/net";

const TONES = ["#E0A33B", "#D2452E", "#7FA7D9", "#6FA37A", "#C78CC4", "#D9B48F", "#8C97D6"];

export function toneOf(a?: string) {
  const d = demoFirm(a);
  if (d) return d.tone;
  if (!a) return "#a9a394";
  let h = 0;
  for (const c of a.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length];
}

export function initialsOf(name: string) {
  const parts = name.replace(/^0x/, "").split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/** A firm as a bead on the thread. */
export function Bead({ address, size }: { address?: string; size?: "s" | "l" }) {
  const { nameOf } = useNet();
  const name = nameOf(address);
  return (
    <span className={`bead ${size ?? ""}`} style={{ ["--tone" as string]: toneOf(address) }} aria-hidden="true">
      {initialsOf(name || "??")}
    </span>
  );
}

export function Who({ address, sub, size }: { address?: string; sub?: string; size?: "s" | "l" }) {
  const { nameOf, firms, me } = useNet();
  const f = address ? firms[address.toLowerCase()] : undefined;
  const isMe = Boolean(me && address && me.toLowerCase() === address.toLowerCase());
  return (
    <span className="who">
      <Bead address={address} size={size} />
      <span style={{ minWidth: 0 }}>
        <b>
          {nameOf(address)}
          {isMe && <span className="muted"> (you)</span>}
        </b>
        {(sub ?? f?.trade) && <small>{sub ?? f?.trade}</small>}
      </span>
    </span>
  );
}
