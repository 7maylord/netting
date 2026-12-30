"use client";

import Link from "next/link";
import LoopExample from "@/components/LoopExample";
import PoolExample from "@/components/PoolExample";
import Sealed from "@/components/Sealed";
import Step from "@/components/Step";
import Veil from "@/components/Veil";
import { DEBTS, ORDERS } from "@/lib/example";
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

/** How an amount stays private: what it is, what happens to it, and what comes out. */
const PRIVATE = [
  {
    title: "Encrypted in your browser",
    text: "When Chidi orders rice or Ada sends an invoice, the number is encrypted on their own device. The chain never gets the number itself.",
    from: `${ORDERS.Chidi.toLocaleString("en-US")} bags`,
    to: null,
  },
  {
    title: "Worked on while encrypted",
    text: "The contract adds up the orders, finds the price they reach, and takes the smallest debt off a loop. It decrypts no order and no debt to do it.",
    from: "The smallest debt",
    to: null,
  },
  {
    title: "Opened only by the right firms",
    text: "Every encrypted number has a list of who may read it. Zama's key network checks that list first, and then the number opens in your browser.",
    from: "Ada's invoice",
    to: DEBTS[0].owed,
  },
];

const SEEN = [
  {
    title: "Everyone can see",
    points: [
      "That an invoice exists, when it is due and whether it is paid",
      "Which invoices were cleared together",
      "Who supplies a group buy, its price levels and the level it reached",
      "Which firms have an account, and when money goes in or out",
    ],
  },
  {
    title: "Only the firms involved can see",
    points: [
      "Which two firms are on an invoice",
      "How much it is for, what was paid and what is still owed",
      "What each shop ordered, and which shops joined",
      "How much a loop took off, and what is in an account",
    ],
  },
];

const FIRMS = [
  {
    who: "Shops",
    title: "Get the bulk price with a small order",
    points: [
      "Join other shops and pay the price you reach together.",
      "Get the goods now and pay when the supplier's credit ends.",
      "No other shop sees what you ordered.",
    ],
    href: "/market",
    go: "Browse group buys",
  },
  {
    who: "Suppliers",
    title: "Sell more at once and keep your customers to yourself",
    points: [
      "Set up to three price levels, a closing time and the days of credit.",
      "Once the group buy succeeds, you can read each order to deliver it.",
      "Competitors see how many shops joined, not who or how much.",
    ],
    href: "/market/new",
    go: "Open a pool",
  },
  {
    who: "Firms that owe and are owed",
    title: "Clear debts without moving money",
    points: [
      "Bill another firm. Only the two of you can read the amount.",
      "When debts go in a circle, the smallest comes off every invoice.",
      "You decide whether loops may go through your invoices.",
    ],
    href: "/invoice/new",
    go: "Bill a firm",
  },
];

const Points = ({ of }: { of: string[] }) => (
  <ul className="points">
    {of.map((p) => (
      <li key={p}>{p}</li>
    ))}
  </ul>
);

export default function Home() {
  const { live, me } = useNet();
  const wallet = useWallet();
  const guest = live && !me;
  const start = guest ? (
    <button className="btn red" onClick={() => void wallet.connect()} disabled={wallet.connecting || !wallet.ready}>
      {wallet.connecting ? "Signing in…" : "Sign in"}
    </button>
  ) : (
    <Link className="btn red" href="/ledger">
      Open your ledger
    </Link>
  );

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
            {start}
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

      <section className="band">
        <div className="split">
          <h2>How it stays private</h2>
          <p className="lede">
            Netting hides two things: the amounts, and who trades with whom. Fully homomorphic encryption from Zama lets the contract add, subtract and
            compare amounts without decrypting them. And you and each partner trade through wallets that only the two of you can recognise.
          </p>
        </div>
        <ol className="moves private">
          {PRIVATE.map((s) => (
            <li key={s.title}>
              <h3>{s.title}</h3>
              <p className="muted">{s.text}</p>
              <div className="turns">
                <span>{s.from}</span>
                <span className="arrow" aria-hidden="true" />
                <Sealed value={s.to} />
              </div>
            </li>
          ))}
        </ol>
        <div className="grid-2">
          {SEEN.map((s) => (
            <div className="panel" key={s.title}>
              <h3>{s.title}</h3>
              <Points of={s.points} />
            </div>
          ))}
        </div>
      </section>

      <section className="band">
        <h2>Who it is for</h2>
        <div className="grid-2 audiences">
          {FIRMS.map((f) => (
            <div className="panel audience" key={f.who}>
              <div className="group">
                <p className="muted small">{f.who}</p>
                <h3>{f.title}</h3>
              </div>
              <Points of={f.points} />
              <Link href={f.href}>{f.go}</Link>
            </div>
          ))}
        </div>
        <div className="row">
          {start}
          {guest && <p className="muted">Use your email or a wallet. Netting gives you test money and pays all network fees.</p>}
        </div>
      </section>

      <section className="band split">
        <div className="copy">
          <h2>Who can read what</h2>
          <p className="lede">
            Choose a person to see the trade as they would. The stranger sees what the chain shows to everyone.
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
