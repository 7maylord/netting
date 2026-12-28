"use client";

import Link from "next/link";
import { useState } from "react";
import type { Address } from "viem";
import { Bead } from "@/components/Bead";
import ClearingSwitch, { ClearingTerms } from "@/components/ClearingSwitch";
import Icon from "@/components/Icon";
import { PageHead } from "@/components/Page";
import Sealed from "@/components/Sealed";
import { DEMO_FIRMS } from "@/lib/engine/demo";
import { short, sym, toUnits } from "@/lib/format";
import { useNet } from "@/lib/net";
import { useWallet } from "@/lib/wallet";

/** The number of a step, and a check once it is done. */
const Mark = ({ step, done }: { step: number; done: boolean }) => (
  <span className="knotnum" role="img" aria-label={`Step ${step}${done ? ", done" : ""}`}>
    {done ? <Icon name="check" /> : step}
  </span>
);

export default function Onboard() {
  const { live, me, setDemoMe, stage, unlock, unlocking, unlockError, firms, saveFirm, engine, run, runThenRead, refresh, balance, remember, clearing, nameOf, snap, loadError } = useNet();
  const wallet = useWallet();
  const mine = me ? firms[me.toLowerCase()] : undefined;
  const [name, setName] = useState(mine?.name ?? "");
  const [trade, setTrade] = useState(mine?.trade ?? "");
  const [saved, setSaved] = useState<string | null>(null);
  const ready = stage === "ready";

  // when the firm or its saved name changes, refill the form (during render, not in an effect)
  const formKey = `${me}|${mine?.name ?? ""}|${mine?.trade ?? ""}`;
  const [seenKey, setSeenKey] = useState(formKey);
  if (seenKey !== formKey) {
    setSeenKey(formKey);
    setName(mine?.name ?? "");
    setTrade(mine?.trade ?? "");
    setSaved(null);
  }

  const steps = [stage !== "out" && stage !== "locked", ready && Boolean(mine?.name), ready && clearing, balance !== null && balance > 0n];
  const done = steps.filter(Boolean).length;

  const save = () =>
    run(ready ? "Saving your firm name" : "Opening your account", async (s) => {
      if (!ready) {
        await engine!.openAccount(me!, s);
        await refresh();
      }
      s("Saving your firm name");
      const where = await saveFirm(name, trade);
      setSaved(where === "server" ? "Saved for every firm to see." : "Saved in this browser.");
    });

  return (
    <>
      <PageHead
        title="Set up your firm"
        lede="Sign in, open your account, choose whether loops can go through your invoices, and get test money to pay with."
        right={<span className="muted">{done} of 4 done</span>}
      />
      <div className="steps">
        <article className={`panel stepcard ${steps[0] ? "done" : ""}`}>
          <Mark step={1} done={steps[0]} />
          <h3>{live ? "Sign in with Privy" : "Choose a demo firm"}</h3>
          <div className="body">
            {live ? (
              me ? (
                <>
                  <p className="muted small">
                    Signed in as <span className="mono">{short(me)}</span>
                    {wallet.label ? ` (${wallet.label})` : ""}.{" "}
                    {stage === "locked"
                      ? "Now sign one message to unlock your account. It costs nothing. This browser makes your keys from it, and they never leave this tab."
                      : "Your keys are in this browser tab. Netting uses another wallet with each firm you trade with, so nobody can tell from the chain who you trade with."}
                  </p>
                  {stage === "locked" && (
                    <div className="row">
                      <button className="btn red" onClick={() => void unlock()} disabled={unlocking}>
                        {unlocking ? "Waiting for your wallet…" : "Unlock"}
                      </button>
                    </div>
                  )}
                  {(unlockError ?? loadError) && <p className="err">{unlockError ?? loadError}</p>}
                </>
              ) : (
                <>
                  <p className="muted small">
                    Use your email or a wallet. If you have no wallet, one is made for you. Netting runs on BSC testnet and pays all network fees.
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
                <p className="muted small">
                  Demo mode runs the contract rules in your browser with five firms from the Lagos story. Switch any time from the top right.
                </p>
                <div className="grid-3">
                  {DEMO_FIRMS.map((f) => (
                    <button
                      key={f.address}
                      className="loop"
                      aria-pressed={me?.toLowerCase() === f.address}
                      onClick={() => setDemoMe(f.address as Address)}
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

        <article className={`panel stepcard ${steps[1] ? "done" : ""}`}>
          <Mark step={2} done={steps[1]} />
          <h3>{live && !ready ? "Open your account" : "Name your firm"}</h3>
          <div className="body">
            <p className="muted small">
              {live && !ready && "Your wallet signs once more, to show that the account is yours. It moves no money. "}
              Every firm on Netting can see your name and that you have an account. Nobody sees who you trade with, or any amount.
            </p>
            <div className="grid-3">
              <label className="field">
                <span>Firm name</span>
                <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Chidi Provisions" disabled={!steps[0]} />
              </label>
              <label className="field">
                <span>Trade (optional)</span>
                <input className="input" value={trade} maxLength={60} onChange={(e) => setTrade(e.target.value)} placeholder="e.g. Shop, Balogun market" disabled={!steps[0]} />
              </label>
            </div>
            <div className="row">
              <button className={`btn ${steps[1] ? "" : "red"}`} disabled={!steps[0] || !snap.now || !name.trim()} onClick={() => void save()}>
                {ready ? "Save name" : "Open account"}
              </button>
              {saved && <span className="small muted">{saved}</span>}
            </div>
          </div>
        </article>

        <article className={`panel stepcard ${steps[2] ? "done" : ""}`}>
          <Mark step={3} done={steps[2]} />
          <h3>Decide on clearing</h3>
          <div className="body">
            <ClearingTerms />
            <ClearingSwitch />
          </div>
        </article>

        <article className={`panel stepcard ${steps[3] ? "done" : ""}`}>
          <Mark step={4} done={steps[3]} />
          <h3>Get test {sym}</h3>
          <div className="body">
            <p className="muted small">
              It goes straight into your account. Your balance is encrypted: only you can read it.
            </p>
            <div className="row">
              <Sealed value={balance} size="mid" />
              <button
                className={`btn ${steps[3] ? "" : "red"}`}
                disabled={!ready}
                onClick={() =>
                  me &&
                  engine &&
                  runThenRead(
                    `Getting 1,000,000 test ${sym}`,
                    (s) => engine.faucet(me, toUnits("1000000"), s), // cUSDCMock mints at most 1,000,000 a call
                    "Done. Reading your new balance",
                    async (s) => remember({ balance: await engine.revealBalance(me, s) }),
                  )
                }
              >
                Get 1m test {sym}
              </button>
              {balance === null && ready && me && (
                <button className="linkish" onClick={() => engine && run("Decrypting your balance", async (s) => remember({ balance: await engine.revealBalance(me, s) }))}>
                  <Icon name="eye" />
                  Show balance
                </button>
              )}
            </div>
          </div>
        </article>

        {me && ready && (
          <div className="row">
            <Link className={`btn ${done === 4 ? "red" : ""}`} href="/ledger">
              Open {nameOf(me)}&apos;s ledger
            </Link>
            <Link className="btn" href="/market">
              Browse group buys
            </Link>
          </div>
        )}
      </div>
    </>
  );
}
