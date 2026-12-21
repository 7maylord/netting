"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import { DEMO_FIRMS } from "@/lib/engine/demo";
import { short } from "@/lib/format";
import { useNet } from "@/lib/net";
import { useWallet } from "@/lib/wallet";
import { Bead } from "./Bead";

/** Top-right: in Demo mode you "stand in" one of five firms; in Live mode you sign in with Privy. */
export default function Identity() {
  const { live, me, setDemoMe, nameOf, engine, refresh } = useNet();
  const wallet = useWallet();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", off);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", off);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  if (live && !me) {
    return (
      <button className="btn red small" onClick={() => void wallet.connect()} disabled={wallet.connecting || !wallet.ready}>
        {wallet.connecting ? "Signing in…" : "Sign in"}
        <span className="stitch" />
      </button>
    );
  }

  return (
    <div className="ident" ref={box}>
      <button className="ident-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Bead address={me ?? undefined} size="s" />
        <b>{me ? nameOf(me) : "Choose a firm"}</b>
      </button>
      {open && (
        <div className="ident-menu" role="menu">
          {live ? (
            <>
              <div className="note">
                Signed in{wallet.label ? ` with ${wallet.label}` : ""} as <span className="mono">{short(me ?? "")}</span>
              </div>
              <Link className="opt" role="menuitem" href="/onboard" onClick={() => setOpen(false)}>
                Set up your firm
              </Link>
              <button className="opt" role="menuitem" onClick={() => void navigator.clipboard?.writeText(me ?? "")}>
                Copy my address
              </button>
              <button
                className="opt"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  void wallet.disconnect();
                }}
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <div className="note">Demo mode. Stand in one firm to see what only that firm can see.</div>
              {DEMO_FIRMS.map((f) => (
                <button
                  key={f.address}
                  className="opt"
                  role="menuitemradio"
                  aria-checked={me?.toLowerCase() === f.address}
                  onClick={() => {
                    setDemoMe(f.address as Address);
                    setOpen(false);
                  }}
                >
                  <Bead address={f.address} size="s" />
                  <span className="who">
                    <span>
                      <b>{f.name}</b>
                      <small>{f.trade}</small>
                    </span>
                  </span>
                </button>
              ))}
              <button
                className="opt"
                role="menuitem"
                onClick={async () => {
                  await engine?.reset?.();
                  await refresh();
                  setOpen(false);
                }}
              >
                <span className="muted small">Put the demo back to the start</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
