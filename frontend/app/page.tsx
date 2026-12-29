"use client";

import Link from "next/link";
import LoopExample from "@/components/LoopExample";
import PoolExample from "@/components/PoolExample";
import Step from "@/components/Step";
import Veil from "@/components/Veil";
import { useNet } from "@/lib/net";
import { useWallet } from "@/lib/wallet";

const STEPS = [
  {
    art: "pool",
    href: "/market",
    title: "Buy together",
    text: "Small orders cost more. So shops join a supplier's pool with encrypted orders, and all pay the price they reach together. No shop sees what the others ordered.",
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
        <h1>Buy cheaper together and clear debts, without showing <span className="dyed">your books</span></h1>
        <div className="copy">
          <p className="lede">
            Netting is private trade financing for small firms. Buy stock together on supplier credit, let debts that go in a circle cancel out, and pay
            what is left. Nobody else sees the amounts, or who you trade with.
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
            <Link className="btn" href="/privacy">
              See who can read what
            </Link>
          </div>
        </div>
        <PoolExample />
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
        <div className="copy">
          <h2>Who can read what</h2>
          <p className="lede">
            Choose a person to see the trade as they would. The contract adds, subtracts and compares amounts without decrypting them, using fully
            homomorphic encryption from Zama.
          </p>
          <p className="muted" style={{ maxWidth: "60ch" }}>
            Who owes whom is hidden too. Everyone else sees an invoice between two wallets, and nothing on the chain says whose they are.
          </p>
          <Link href="/privacy">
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
