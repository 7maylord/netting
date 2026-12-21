"use client";

import Link from "next/link";
import { useNet } from "@/lib/net";
import Identity from "./Identity";
import KnotMark from "./KnotMark";

export default function TopBar() {
  const { live } = useNet();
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
        <Identity />
      </div>
    </header>
  );
}
