"use client";

import Link from "next/link";
import { useState } from "react";
import KnotStage from "@/components/KnotStage";
import Veil from "@/components/Veil";
import { useNet } from "@/lib/net";
import { useWallet } from "@/lib/wallet";

export default function Home() {
  const { live, me } = useNet();
  const wallet = useWallet();
  const [cleared, setCleared] = useState(false);

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <span className="kicker rise">Private trade credit · BNB Chain · Zama FHE</span>
          <h1 className="rise d1">
            Debts that go round in a circle <em>cancel out.</em>
          </h1>
          <p className="lede rise d2">
            Chidi owes Ada. Ada owes Musa. Musa owes Chidi. Netting takes the smallest amount off every invoice in the loop, so less money has to
            move. Every amount stays encrypted, even while the contract does the sums. Each firm sees only its own books.
          </p>
          <div className="tally rise d3" aria-live="polite">
            <div>
              <b>{cleared ? "₦7.5m" : "₦9.5m"}</b>
              <span>{cleared ? "of debt removed" : "owed round the loop"}</span>
            </div>
            <div>
              <b>₦0</b>
              <span>money moved</span>
            </div>
            <div>
              <b>0</b>
              <span>books shown to others</span>
            </div>
          </div>
          <div className="row rise d3">
            {live ? (
              me ? (
                <Link className="btn red" href="/ledger">
                  Open your ledger
                  <span className="stitch" />
                </Link>
              ) : (
                <button className="btn red" onClick={() => void wallet.connect()}>
                  Sign in to start
                  <span className="stitch" />
                </button>
              )
            ) : (
              <Link className="btn red" href="/ledger">
                Stand in Chidi&apos;s shop
                <span className="stitch" />
              </Link>
            )}
            <Link className="btn ghost" href="/privacy">
              What stays secret
            </Link>
          </div>
        </div>
        <KnotStage onCleared={() => setCleared(true)} />
      </section>

      <hr className="seam" />

      <section style={{ display: "grid", gap: 22 }}>
        <div className="page-head-row">
          <div style={{ display: "grid", gap: 10 }}>
            <span className="kicker">Three moves</span>
            <h2>
              Buy together. Owe in private. <em>Pay what is left.</em>
            </h2>
          </div>
        </div>
        <div className="weave">
          <Link className="weft" href="/market">
            <span className="num">i</span>
            <svg className="glyph" viewBox="0 0 300 92" aria-hidden="true">
              {[40, 70, 52, 88].map((h, i) => (
                <rect key={i} x={20 + i * 62} y={92 - h} width={44} height={h} rx={6} fill={i === 3 ? "#D2452E" : "rgba(239,232,218,0.14)"} />
              ))}
              <path d="M10 30 H290" stroke="#E0A33B" strokeDasharray="4 6" strokeWidth="2" />
            </svg>
            <h3>Pool an order, hide your volume</h3>
            <p className="muted small">
              Five shops join Ada&apos;s rice pool with sealed order sizes. The contract checks the encrypted total against her price tiers and shows only which
              tier was reached.
            </p>
            <span className="go">Market · Mercury →</span>
          </Link>
          <Link className="weft" href="/concord">
            <span className="num">ii</span>
            <svg className="glyph" viewBox="0 0 300 92" aria-hidden="true">
              <path d="M150 10 L230 80 L70 80 Z" fill="none" stroke="#D2452E" strokeWidth="4" strokeLinejoin="round" />
              <path d="M70 80 L230 80" stroke="#0E1330" strokeWidth="8" />
              <path d="M70 80 L110 80 M190 80 L230 80" stroke="#D2452E" strokeWidth="2" strokeDasharray="3 5" />
              {[
                [150, 10],
                [230, 80],
                [70, 80],
              ].map(([x, y], i) => (
                <circle key={i} cx={x} cy={y} r={9} fill="#EFE8DA" stroke="#0E1330" strokeWidth={3} />
              ))}
            </svg>
            <h3>Clear the loops, move no money</h3>
            <p className="muted small">
              A bot finds loops in the public list of who owes whom. The contract finds the smallest amount under encryption and takes it off each invoice.
            </p>
            <span className="go">Clearing · Concordia →</span>
          </Link>
          <Link className="weft" href="/settle">
            <span className="num">iii</span>
            <svg className="glyph" viewBox="0 0 300 92" aria-hidden="true">
              <path d="M20 60 Q150 -10 280 60" fill="none" stroke="rgba(210,69,46,0.5)" strokeWidth="2" strokeDasharray="3 5" />
              <circle cx="150" cy="25" r="16" fill="#E0A33B" stroke="#0E1330" strokeWidth="3" />
              <circle cx="20" cy="60" r="9" fill="#D2452E" />
              <circle cx="280" cy="60" r="9" fill="#E0A33B" />
            </svg>
            <h3>Pay the rest, keep the amount secret</h3>
            <p className="muted small">
              On day 30 Chidi pays what is left in a confidential stablecoin. The chain shows that a payment happened, not how much.
            </p>
            <span className="go">Pay · Moneta →</span>
          </Link>
        </div>
      </section>

      <hr className="seam" />

      <section className="grid-2" style={{ alignItems: "start" }}>
        <div style={{ display: "grid", gap: 14 }}>
          <span className="kicker">Who can read what</span>
          <h2>
            Pick a seat. <em>See only what that seat can see.</em>
          </h2>
          <p className="lede">
            Amounts are encrypted with fully homomorphic encryption from Zama. The contract adds, subtracts and compares them without decrypting. Only the
            two firms on an invoice can decrypt it. The list of who owes whom stays public, so anyone can find loops without a trusted operator.
          </p>
          <Link className="linkish" href="/privacy">
            The full privacy table
          </Link>
        </div>
        <div className="panel hem">
          <Veil />
        </div>
      </section>
    </>
  );
}
