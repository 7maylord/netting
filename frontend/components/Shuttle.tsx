"use client";

import { useNet } from "@/lib/net";
import { useWallet } from "@/lib/wallet";
import Icon from "./Icon";

/** Shows each step of a long action (encrypt, sign, wait, decrypt), and why it failed if it did. */
export default function Shuttle() {
  const { activity: action } = useNet();
  const { error } = useWallet(); // a failed sign-in must be seen on every page
  const activity = action ?? (error ? { label: "Sign in", step: "", state: "err", error } : null);
  if (!activity) return null;
  return (
    <div className={`shuttle ${activity.state}`} role="status" aria-live="polite">
      <span className="spool">{activity.state !== "run" && <Icon name={activity.state === "ok" ? "check" : "alert"} />}</span>
      <div style={{ minWidth: 0 }}>
        <b>{activity.label}</b>
        <span>{activity.state === "err" ? activity.error : activity.step}</span>
      </div>
    </div>
  );
}
