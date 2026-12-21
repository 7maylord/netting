"use client";

import type { ReactNode } from "react";
import { useNet } from "@/lib/net";
import { useWallet } from "@/lib/wallet";
import KnotMark from "./KnotMark";

export function PageHead({ kicker, title, lede, right }: { kicker: string; title: ReactNode; lede?: ReactNode; right?: ReactNode }) {
  return (
    <header className="page-head">
      <span className="kicker rise">{kicker}</span>
      <div className="page-head-row">
        <h1 className="rise d1">{title}</h1>
        {right && <div className="row rise d2">{right}</div>}
      </div>
      {lede && <p className="lede rise d2">{lede}</p>}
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
      <div className="panel hem" style={{ display: "grid", justifyItems: "center", gap: 14, textAlign: "center", padding: 40 }}>
        <KnotMark size={64} />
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
  if (loading) return <div className="empty">Reading the loom…</div>;
  return <>{children}</>;
}
