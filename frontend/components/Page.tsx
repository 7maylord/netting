"use client";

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

/** Live mode needs a signed-in wallet; Demo mode always has a firm. */
export function NeedMe({ children, why }: { children: ReactNode; why: string }) {
  const { me, live, loading, loadError } = useNet();
  const wallet = useWallet();
  if (loadError) {
    return (
      <div className="empty">
        <p>Could not read the contracts: {loadError}</p>
        <p className="small">Check the RPC and the contract addresses in the env settings.</p>
      </div>
    );
  }
  if (live && !me) {
    return (
      <div className="panel" style={{ display: "grid", justifyItems: "center", gap: 14, textAlign: "center", padding: 40 }}>
        <h2>Sign in to {why}</h2>
        <p className="muted" style={{ maxWidth: "44ch", margin: 0 }}>
          Privy signs you in with email or a wallet. Your amounts are decrypted in this browser only, with a key that belongs to your wallet.
        </p>
        <button className="btn red" onClick={() => void wallet.connect()} disabled={wallet.connecting}>
          {wallet.connecting ? "Signing in…" : "Sign in"}
        </button>
        {wallet.error && <p className="err">{wallet.error}</p>}
      </div>
    );
  }
  if (loading) return <div className="empty">Loading…</div>;
  return <>{children}</>;
}
