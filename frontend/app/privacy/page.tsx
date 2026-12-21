import Link from "next/link";
import type { Metadata } from "next";
import Veil from "@/components/Veil";

export const metadata: Metadata = { title: "Privacy" };

const ROWS = [
  ["Invoice amount and what is still owed", "Encrypted", "The creditor, the debtor, and viewers they add"],
  ["Amount cleared in a loop", "Encrypted", "Each firm in the loop works it out from its own invoice"],
  ["A firm's total cleared amount", "Encrypted", "That firm"],
  ["Pool order size", "Encrypted", "The member; the supplier after the pool succeeds"],
  ["Pool total", "Encrypted", "Nobody"],
  ["Tier reached", "Public at close", "Everyone"],
  ["Payment amount", "Encrypted (ERC-7984)", "Payer and payee"],
  ["Token balance", "Encrypted (ERC-7984)", "The holder"],
  ["Who owes whom, due dates, pool members, clearing switch", "Public", "Everyone"],
  ["Firm names", "Off chain, public", "Everyone (names only, never amounts)"],
];

export default function Privacy() {
  return (
    <>
      <header className="page-head">
        <span className="kicker">Privacy · Tacita, goddess of silence</span>
        <h1>
          What stays secret, <em>and from whom.</em>
        </h1>
        <p className="lede">
          Netting uses fully homomorphic encryption (FHE) from Zama. The contract adds, subtracts, takes the minimum and compares encrypted numbers
          without ever decrypting them. Each encrypted value has an access list on chain. Your browser decrypts only values whose list includes your
          wallet.
        </p>
      </header>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="panel hem">
          <Veil />
        </div>
        <div className="panel">
          <h3>The full table</h3>
          <div className="veil-table" style={{ marginTop: 12 }}>
            {ROWS.map(([what, how, who]) => (
              <div className="veil-row" key={what}>
                <div>
                  <div>{what}</div>
                  <div className="note">{who}</div>
                </div>
                <span className={`pill ${how.startsWith("Public") || how.startsWith("Off") ? "" : "active"}`}>{how}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <hr className="seam" />

      <div className="grid-3">
        <div className="panel">
          <h3>Why who-owes-whom is public</h3>
          <p className="muted small">
            Anyone must be able to find loops without a trusted operator. That needs the graph. Hiding it needs secure hardware or multi-party
            computation, which Netting leaves out on purpose.
          </p>
        </div>
        <div className="panel">
          <h3>What a loop tells its firms</h3>
          <p className="muted small">
            Every firm in a cleared loop sees its own invoice go down by the same amount, so each learns that amount. Firms outside the loop learn
            nothing. A firm that keeps clearing off is never in a loop.
          </p>
        </div>
        <div className="panel">
          <h3>What the server keeps</h3>
          <p className="muted small">
            Firm names, pool product names and a log of clearing transactions. Never an amount. The browser never talks to the database: only the Next.js
            server does, after you sign a message.
          </p>
        </div>
      </div>
      <p style={{ marginTop: 28 }}>
        <Link className="linkish" href="/concord">
          See the public graph
        </Link>
      </p>
    </>
  );
}
