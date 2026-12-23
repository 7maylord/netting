"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { toggleCurrency } from "@/lib/fx";
import { useNet } from "@/lib/net";
import Identity from "./Identity";
import KnotMark from "./KnotMark";

const PAGES = [
  { href: "/ledger", label: "Ledger", match: ["/ledger", "/invoice"] },
  { href: "/market", label: "Market", match: ["/market"] },
  { href: "/concord", label: "Clearing", match: ["/concord"] },
  { href: "/settle", label: "Pay", match: ["/settle"] },
  { href: "/onboard", label: "Your firm", match: ["/onboard"] },
  { href: "/privacy", label: "Privacy", match: ["/privacy"] },
];

export default function TopBar() {
  const path = usePathname() || "/";
  const { live, fx } = useNet();
  const rate = fx.ngnPerUsd;
  return (
    <header className="topbar">
      <Link href="/" className="brand" aria-label="Netting home">
        <KnotMark />
        <b>Netting</b>
      </Link>
      <nav className="nav" aria-label="Main">
        {PAGES.map((p) => (
          <Link key={p.href} href={p.href} aria-current={p.match.some((m) => path === m || path.startsWith(m + "/")) ? "page" : undefined}>
            {p.label}
          </Link>
        ))}
      </nav>
      <div className="topbar-right">
        <span className={`mode ${live ? "live" : ""}`} title={live ? "Live on BSC testnet" : "Demo: the contract rules run in your browser"}>
          <i aria-hidden="true" />
          <span>{live ? "BSC testnet" : "Demo"}</span>
        </span>
        <button
          className="mode"
          onClick={toggleCurrency}
          disabled={!rate}
          aria-label={rate ? `Amounts in ${fx.shown === "USD" ? "USDC" : "naira"}. Switch currency.` : "Live USDC to naira rate unavailable"}
          title={rate ? `1 USDC ≈ ₦${rate.toLocaleString("en-NG", { maximumFractionDigits: 2 })} · CoinGecko${fx.at ? `, ${new Date(fx.at * 1000).toLocaleTimeString()}` : ""}` : "No live rate right now"}
        >
          <span>{rate ? (fx.shown === "USD" ? "USDC" : "NGN") : "No rate"}</span>
        </button>
        <Identity />
      </div>
    </header>
  );
}
