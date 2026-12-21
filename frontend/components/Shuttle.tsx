"use client";

import { useNet } from "@/lib/net";

/** The shuttle carries each long action across the loom: encrypt, sign, wait, decrypt. */
export default function Shuttle() {
  const { activity } = useNet();
  if (!activity) return null;
  return (
    <div className={`shuttle ${activity.state}`} role="status" aria-live="polite">
      <span className="spool" aria-hidden="true" />
      <div style={{ minWidth: 0 }}>
        <b>{activity.label}</b>
        <span>{activity.state === "err" ? activity.error : activity.step}</span>
      </div>
    </div>
  );
}
