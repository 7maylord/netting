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
  headers: async () => [{ source: "/zama/:file", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] }],
};

export default nextConfig;
