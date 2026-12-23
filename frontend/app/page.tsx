"use client";

import Link from "next/link";
import LoopExample from "@/components/LoopExample";
import Veil from "@/components/Veil";
import { useNet } from "@/lib/net";
import { useWallet } from "@/lib/wallet";

const STEPS = [
  {
    href: "/market",
    title: "Buy together",
    text: "Shops join a supplier's pool with private order sizes. The contract checks the total against the supplier's price tiers and shows only which tier was reached.",
    go: "Browse group buys",
  },
  {
    href: "/concord",
    title: "Clear what cancels out",
    text: "Anyone can find loops in the public list of who owes whom. The contract takes the smallest amount in a loop off every invoice in it. No money moves.",
    go: "See loops to clear",
  },
  {
    href: "/settle",
    title: "Pay what is left",
    text: "Pay the rest of an invoice in a confidential stablecoin. The chain shows that a payment happened, not how much it was.",
    go: "Pay an invoice",
  },
];

export default function Home() {
  const { live, me } = useNet();
  const wallet = useWallet();

  return (
    <>
      <section className="hero rise">
        <div className="hero-copy">
          <h1>Clear invoices that cancel out, without showing your books</h1>
          <p className="lede">
            When firms owe each other in a loop, Netting takes the smallest debt off every invoice in it, so everyone has less to pay. Amounts stay
            encrypted. Only the two firms on an invoice can read them.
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
            <li key={s.href}>
              <h3>{s.title}</h3>
              <p className="muted">{s.text}</p>
              <Link className="linkish" href={s.href}>
                {s.go}
              </Link>
            </li>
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
            The list of who owes whom is public, so anyone can find loops and no operator has to be trusted.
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
