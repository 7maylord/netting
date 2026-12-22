"use client";

import Link from "next/link";
import { toggleCurrency } from "@/lib/fx";
import { useNet } from "@/lib/net";
import Identity from "./Identity";
import KnotMark from "./KnotMark";

export default function TopBar() {
  const { live, fx } = useNet();
  const rate = fx.ngnPerUsd;
  return (
    <header className="topbar">
      <Link href="/" className="brand" aria-label="Netting home">
        <KnotMark />
        <b>Netting</b>
      </Link>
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
