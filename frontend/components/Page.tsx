"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useNet } from "@/lib/net";
import { useWallet } from "@/lib/wallet";

export function PageHead({ title, lede, right }: { title: ReactNode; lede?: ReactNode; right?: ReactNode }) {
  return (
    <header className="page-head rise">
      <div className="page-head-row">
        <h1>{title}</h1>
        {right && <div className="row">{right}</div>}
      </div>
      {lede && <p className="lede">{lede}</p>}
    </header>
  );
}

/** A yes or no, with a line that says what it does. */
export function Choice({ on, set, title, children, disabled }: { on: boolean; set: (on: boolean) => void; title: string; children: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" className="switch" role="switch" aria-checked={on} onClick={() => set(!on)} disabled={disabled}>
      <span className="track">
        <span className="knob" />
      </span>
      <span>
        <b>{title}</b>
        <br />
        <span className="small muted">{children}</span>
      </span>
    </button>
  );
}

function Gate({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="panel" style={{ display: "grid", justifyItems: "center", gap: 14, textAlign: "center", padding: 40 }}>
      <h2>{title}</h2>
      <p className="muted" style={{ maxWidth: "48ch", margin: 0 }}>
        {text}
      </p>
      {children}
    </div>
  );
}

/** Live mode needs a signed-in firm with its keys unlocked and an account; Demo mode always has one. */
export function NeedMe({ children, why }: { children: ReactNode; why: string }) {
  const { stage, snap, loading, loadError, unlock, unlocking, unlockError } = useNet();
  const wallet = useWallet();
  if (loadError && !snap.now) {
    return (
      <div className="empty">
        <p>Netting could not load. {loadError}</p>
        <p className="small">This page tries again by itself every 15 seconds.</p>
      </div>
    );
  }
  if (stage === "out" && !loading) {
    return (
      <Gate title={`Sign in to ${why}`} text="Use your email or a wallet. Your amounts are decrypted in this browser only, with keys that only you have.">
        <button className="btn red" onClick={() => void wallet.connect()} disabled={wallet.connecting}>
          {wallet.connecting ? "Signing in…" : "Sign in"}
        </button>
        {wallet.error && <p className="err">{wallet.error}</p>}
      </Gate>
    );
  }
  if (stage === "locked") {
    return (
      <Gate title="Unlock your account" text="Sign one message with your wallet. It costs nothing. This browser makes your keys from it, and they never leave this tab.">
        <button className="btn red" onClick={() => void unlock()} disabled={unlocking}>
          {unlocking ? "Waiting for your wallet…" : "Unlock"}
        </button>
        {unlockError && <p className="err">{unlockError}</p>}
      </Gate>
    );
  }
  if (loading) return <div className="empty">Loading…</div>;
  if (stage === "new") {
    return (
      <Gate title={`Open your account to ${why}`} text="It takes a minute and costs nothing. Other firms can bill you, and you can bill them, as soon as you have one.">
        <Link className="btn red" href="/onboard">
          Open your account
        </Link>
      </Gate>
    );
  }
  return (
    <>
      {loadError && (
        <p className="err" role="status">
          This may be out of date. {loadError}
        </p>
      )}
      {children}
    </>
  );
}
