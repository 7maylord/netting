import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/fraunces/full.css";
import "@fontsource-variable/fraunces/full-italic.css";
import "@fontsource-variable/instrument-sans/index.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./globals.css";
import Providers from "./providers";

export const metadata: Metadata = {
  title: { default: "Netting · debts that go round in a circle cancel out", template: "%s · Netting" },
  description:
    "Small firms pool orders, owe each other on encrypted invoices, and clear debt loops with no money moved. Built on BNB Smart Chain with Zama FHE.",
  applicationName: "Netting",
};

export const viewport: Viewport = {
  themeColor: "#0E1330",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
