"use client";

import type { ReactNode } from "react";
import { WalletProvider } from "@/lib/wallet";
import { NetProvider } from "@/lib/net";
import Loom from "@/components/Loom";
import TopBar from "@/components/TopBar";
import Shuttle from "@/components/Shuttle";

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <WalletProvider>
      <NetProvider>
        <Loom />
        <div className="frame">
          <a className="skip" href="#main">
            Skip to content
          </a>
          <TopBar />
          <main id="main">{children}</main>
          <footer className="foot">
            <span>Netting: private trade financing on BNB Smart Chain, encrypted with Zama FHE.</span>
            <span>BNB Privacy Hackathon, Zama track</span>
          </footer>
        </div>
        <Shuttle />
      </NetProvider>
    </WalletProvider>
  );
}
