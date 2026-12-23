"use client";

import Link from "next/link";
import { useState } from "react";
import type { Address } from "viem";
import { Bead } from "@/components/Bead";
import { PageHead } from "@/components/Page";
import Sealed from "@/components/Sealed";
import { DEMO_FIRMS } from "@/lib/engine/demo";
import { short, sym, toUnits } from "@/lib/format";
import { partnersOf } from "@/lib/graph";
import { useNet } from "@/lib/net";
import { useWallet } from "@/lib/wallet";

export default function Onboard() {
  const { live, me, setDemoMe, firms, saveFirm, snap, engine, run, refresh, balance, remember, nameOf } = useNet();
  const wallet = useWallet();
  const mine = me ? firms[me.toLowerCase()] : undefined;
  const [name, setName] = useState(mine?.name ?? "");
  const [trade, setTrade] = useState(mine?.trade ?? "");
  const [saved, setSaved] = useState<string | null>(null);
  const myPeers = me ? (snap.trust[me.toLowerCase()] ?? []) : [];
  const consent = myPeers.length > 0;
  const partners = me ? partnersOf(me, snap.invoices) : [];

  // when the firm or its saved name changes, refill the form (during render, not in an effect)
  const formKey = `${me}|${mine?.name ?? ""}|${mine?.trade ?? ""}`;
  const [seenKey, setSeenKey] = useState(formKey);
  if (seenKey !== formKey) {
    setSeenKey(formKey);
    setName(mine?.name ?? "");
    setTrade(mine?.trade ?? "");
    setSaved(null);
  }

  const steps = [Boolean(me), Boolean(mine?.name), consent, balance !== null && balance > 0n];
  const done = steps.filter(Boolean).length;

  return (
    <>
      <PageHead
        kicker="Your firm · Portunus, keeper of the gate"
        title={
          <>
            Four knots to <em>join the loom.</em>
          </>
        }
        lede="Sign in, give your firm a name others will recognise, decide whether your invoices may be cleared in loops, and get test tokens to pay with."
        right={<span className="mono small muted">{done} of 4 tied</span>}
      />
      <div className="steps">
        <article className={`stepcard ${steps[0] ? "done" : ""}`}>
          <span className="knotnum">1</span>
          <div className="body">
            <h3>{live ? "Sign in with Privy" : "Pick the firm you stand in"}</h3>
            {live ? (
              me ? (
                <p className="muted small" style={{ margin: 0 }}>
                  Signed in as <span className="mono">{short(me)}</span>
                  {wallet.label ? ` (${wallet.label})` : ""}. Your wallet holds the key that decrypts your amounts.
                </p>
              ) : (
                <>
                  <p className="muted small" style={{ margin: 0 }}>
                    Email or an existing wallet. Privy makes a wallet for you if you have none. Netting runs on BSC testnet.
                  </p>
                  <div className="row">
                    <button className="btn red" onClick={() => void wallet.connect()} disabled={wallet.connecting || !wallet.ready}>
                      {wallet.connecting ? "Signing in…" : "Sign in"}
                    </button>
                  </div>
                  {wallet.error && <p className="err">{wallet.error}</p>}
                </>
              )
            ) : (
              <>
                <p className="muted small" style={{ margin: 0 }}>
                  Demo mode runs the contract rules in your browser with five firms from the Lagos story. Switch any time from the top right.
                </p>
                <div className="grid-3">
                  {DEMO_FIRMS.map((f) => (
                    <button
                      key={f.address}
                      className="loop"
                      aria-pressed={me?.toLowerCase() === f.address}
                      onClick={() => setDemoMe(f.address as Address)}
                      style={{ alignContent: "start" }}
                    >
                      <span className="who">
                        <Bead address={f.address} />
                        <span>
                          <b>{f.name}</b>
                          <small>{f.trade}</small>
                        </span>
                      </span>
                      <span className="small muted">{f.blurb}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </article>

        <article className={`stepcard ${steps[1] ? "done" : ""}`}>
          <span className="knotnum">2</span>
          <div className="body">
            <h3>Name your firm</h3>
            <p className="muted small" style={{ margin: 0 }}>
              Other firms see this name next to your wallet. It is the only thing stored off chain{live ? " (in the Netting database, if it is set up; otherwise in this browser)" : ""}. No
              amount is ever stored there.
            </p>
            <div className="grid-2">
              <label className="field">
                <span>Firm name</span>
                <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Chidi Provisions" disabled={!me} />
              </label>
              <label className="field">
                <span>Trade (optional)</span>
                <input className="input" value={trade} maxLength={60} onChange={(e) => setTrade(e.target.value)} placeholder="Shop, Balogun market" disabled={!me} />
              </label>
            </div>
            <div className="row">
              <button
                className="btn"
                disabled={!me || !name.trim()}
                onClick={() =>
                  run("Saving your firm name", async (s) => {
                    s(live ? "Sign the message (no gas) so the server knows this wallet is yours" : "Saving");
                    const where = await saveFirm(name, trade);
                    setSaved(where === "server" ? "Saved for every firm to see." : "Saved in this browser.");
                  })
                }
              >
                Save name
              </button>
              {saved && <span className="small muted">{saved}</span>}
            </div>
          </div>
        </article>

        <article className={`stepcard ${steps[2] ? "done" : ""}`}>
          <span className="knotnum">3</span>
          <div className="body">
            <h3>Decide on clearing</h3>
            <p className="muted small" style={{ margin: 0 }}>
              Each loop lowers what you owe and what you are owed by the same amount, so your net position never changes. Every firm in a loop learns
              that amount, so a loop clears only if every firm in it has accepted every other. Turning clearing on accepts the firms you trade with;
              accept others from the Clearing page when a loop needs them. You can turn it off at any time.
            </p>
            <button
              className="switch"
              role="switch"
              aria-checked={consent}
              disabled={!me || (!consent && partners.length === 0)}
              onClick={() =>
                me &&
                engine &&
                run(consent ? "Turning clearing off" : "Turning clearing on", async (s) => {
                  await engine.setPeers(me, consent ? myPeers : partners, !consent, s);
                  await refresh();
                })
              }
            >
              <span className="track">
                <span className="knob" />
              </span>
              <span>
                {consent
                  ? `Clearing is on with ${myPeers.length} firm${myPeers.length > 1 ? "s" : ""}`
                  : partners.length
                    ? "Clearing is off"
                    : "Clearing is off: no trading partners yet"}
              </span>
            </button>
          </div>
        </article>

        <article className={`stepcard ${steps[3] ? "done" : ""}`}>
          <span className="knotnum">4</span>
          <div className="body">
            <h3>Get test {sym}</h3>
            <p className="muted small" style={{ margin: 0 }}>
              A confidential test token for BSC testnet. Your balance is encrypted: only you can read it.
            </p>
            <div className="row">
              <Sealed value={balance} size="mid" />
              <button
                className="btn"
                disabled={!me}
                onClick={() =>
                  me &&
                  engine &&
                  run(`Minting 1,000,000 test ${sym}`, async (s) => {
                    await engine.faucet(me, toUnits("1000000"), s); // cUSDCMock mints at most 1,000,000 a call
                    remember({ balance: await engine.revealBalance(me, s) });
                  })
                }
              >
                Mint 1m {sym}
              </button>
              {balance === null && me && (
                <button className="linkish" onClick={() => engine && run("Unsealing your balance", async (s) => remember({ balance: await engine.revealBalance(me, s) }))}>
                  Unseal balance
                </button>
              )}
            </div>
          </div>
        </article>
      </div>
      {me && (
        <div className="row" style={{ marginTop: 28 }}>
          <Link className="btn red" href="/ledger">
            Open {nameOf(me)}&apos;s ledger
          </Link>
          <Link className="btn ghost" href="/market">
            Browse group buys
          </Link>
        </div>
      )}
    </>
  );
}
