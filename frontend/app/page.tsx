"use client";

import Link from "next/link";
import LoopExample from "@/components/LoopExample";
import Step from "@/components/Step";
import Veil from "@/components/Veil";
import { useNet } from "@/lib/net";
import { useWallet } from "@/lib/wallet";

const STEPS = [
  {
    art: "pool",
    href: "/market",
    title: "Buy together",
    text: "Shops join a supplier's pool with private order sizes. The contract checks the total against the supplier's price tiers and shows only which tier was reached.",
    go: "Browse group buys",
  },
  {
    art: "loop",
    href: "/concord",
    title: "Clear what cancels out",
    text: "When debts go round in a loop, the smallest amount comes off every invoice in it. No money moves. A bot finds the loops by code numbers, not by names or amounts.",
    go: "See your loops",
  },
  {
    art: "pay",
    href: "/settle",
    title: "Pay what is left",
    text: "Pay the rest of an invoice from a private account. The chain shows that an invoice was paid, not by whom or how much.",
    go: "Pay an invoice",
  },
] as const;

export default function Home() {
  const { live, me } = useNet();
  const wallet = useWallet();

  return (
    <>
      <section className="hero rise">
        <div className="hero-copy">
          <h1>Clear invoices that cancel out, without showing <span className="dyed">your books</span></h1>
          <p className="lede">
            Netting is private trade financing for small firms. Buy stock together on supplier credit, clear debts that go in a circle, and pay what is
            left. Only the two firms on an invoice can see whose it is and read the amount.
          </p>
          <div className="row">
            {live && !me ? (
              <button className="btn red" onClick={() => void wallet.connect()} disabled={wallet.connecting || !wallet.ready}>
                {wallet.connecting ? "Signing in…" : "Sign in"}
              </button>
            ) : (
              <Link className="btn red" href="/ledger">
                Open your ledger
              </Link>
            )}
            <Link className="btn ghost" href="/privacy">
              See who can read what
            </Link>
          </div>
        </div>
        <LoopExample />
      </section>

      <section className="band">
        <h2>How a trade runs on Netting</h2>
        <ol className="moves">
          {STEPS.map((s) => (
            <Step key={s.href} {...s} />
          ))}
        </ol>
      </section>

      <section className="band split">
        <div style={{ display: "grid", gap: 14, alignContent: "start" }}>
          <h2>Who can read what</h2>
          <p className="lede" style={{ margin: 0 }}>
            Choose a person to see the trade as they would. The contract adds, subtracts and compares amounts without decrypting them, using fully
            homomorphic encryption from Zama.
          </p>
          <p className="muted" style={{ margin: 0, maxWidth: "60ch" }}>
            Who owes whom is hidden too. Everyone else sees an invoice between two wallets, and nothing on the chain says whose they are.
          </p>
          <Link className="linkish" href="/privacy">
            Read the full privacy table
          </Link>
        </div>
        <div className="panel">
          <Veil />
        </div>
      </section>
    </>
  );
}
