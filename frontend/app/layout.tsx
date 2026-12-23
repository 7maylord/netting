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
  title: { default: "Netting · private trade financing", template: "%s · Netting" },
  description:
    "Private trade financing for small firms: buy together on supplier credit, clear debts that go in a circle, and pay what is left. Every amount stays encrypted.",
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
