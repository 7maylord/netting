import type { Metadata } from "next";
import Veil from "@/components/Veil";

export const metadata: Metadata = { title: "Privacy" };

const ROWS = [
  ["Invoice amount and what is still owed", "Encrypted", "The two firms on it, and viewers they add"],
  ["Which two firms are on an invoice", "Hidden", "Those two firms. Everyone else sees two wallets"],
  ["Amount cleared in a loop", "Encrypted", "The firms in the loop. It is all that was left on the smallest invoice"],
  ["Which firms were in a loop", "Hidden", "Each firm knows its own two partners. In a loop of three, that is everyone"],
  ["Order size in a pool", "Encrypted", "The buyer, and the supplier after the pool succeeds"],
  ["Who buys in a pool", "Hidden", "The supplier. Everyone else sees how many buyers there are"],
  ["Pool total", "Encrypted", "Nobody"],
  ["Payment amount", "Encrypted", "The two firms on the invoice"],
  ["Who paid", "Hidden", "The two firms. Everyone else sees up to 32 accounts change at once"],
  ["Account balance", "Encrypted", "The firm"],
  ["That an invoice exists, its due date and its status", "Public", "Everyone"],
  ["Which invoices were cleared together", "Public", "Everyone"],
  ["A pool's supplier, price tiers and tier reached", "Public", "Everyone"],
  ["Which firms have an account, and when money goes in or out", "Public", "Everyone, but never how much"],
  ["Firm names", "Public", "Everyone"],
];

export default function Privacy() {
  return (
    <>
      <header className="page-head rise">
        <h1>Who can read what</h1>
        <p className="lede">
          Netting uses fully homomorphic encryption (FHE) from Zama. The contract adds, subtracts, takes the minimum and compares encrypted numbers
          without ever decrypting them. Each encrypted value has an access list on chain. Your browser decrypts only values whose list includes one of
          your wallets.
        </p>
      </header>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div style={{ display: "grid", gap: 18 }}>
          <div className="panel">
            <Veil />
          </div>
          <div className="panel">
            <h3>How partners stay hidden</h3>
            <p className="muted small">
              You and each partner share wallets that only the two of you can recognise. The app makes them from your keys, and Netting pays their network
              fees, so nothing on the chain leads from them to your firm. You can switch to new wallets for a partner whenever you like.
            </p>
          </div>
          <div className="panel">
            <h3>How loops are found without names</h3>
            <p className="muted small">
              Each firm has a secret number. The clearing bot gets a short code made from it, so it can tell that code 71 owes code 35, but not who they
              are. The contract compares the encrypted numbers themselves. If the bot or anyone else sends a loop that does not close, it takes nothing.
            </p>
          </div>
          <div className="panel">
            <h3>What can still give you away</h3>
            <p className="muted small">
              Few firms and good timing: someone who knows when you traded can guess which invoice is yours. Each loop also ties its invoices together, so
              many loops say more about you than one. And because Netting pays the network fees of your wallets, its server could work out which belong
              together if it kept a record. It keeps none.
            </p>
          </div>
          <div className="panel">
            <h3>What the server keeps</h3>
            <p className="muted small">
              Firm names and the product names of pools, which are public. Never an amount, and never who trades with whom. The browser never talks to the
              database: only our server does, after your account has signed in.
            </p>
          </div>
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
                <span className={`pill ${how === "Public" ? "" : "active"}`} style={{ justifySelf: "start" }}>{how}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
