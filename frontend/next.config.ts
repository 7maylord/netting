import type { NextConfig } from "next";
import { ZAMA_RELAYER } from "./lib/env";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // keep `next dev` from writing AGENTS.md into the repo
  agentRules: false,
  experimental: { agentUpgrade: false },
  // The FHE SDK talks to /api/zama so that its key file comes from this site (app/api/zama/v2/keyurl).
  // The browser is sent straight to Zama for everything else: nothing is proxied.
  redirects: async () => [{ source: "/api/zama/:path((?!v2/keyurl$).*)", destination: `${ZAMA_RELAYER}/:path`, permanent: false }],
  headers: async () => [
    // Lets Zama's encryption use every processor core: 4 seconds instead of 10. Only Chrome and Edge know this header.
    // The older pair of headers that does the same would block Privy's sign-in frame.
    { source: "/:path*", headers: [{ key: "Document-Isolation-Policy", value: "isolate-and-credentialless" }] },
    { source: "/zama/:file", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
  ],
};

export default nextConfig;
