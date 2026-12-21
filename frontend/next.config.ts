import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // keep `next dev` from writing AGENTS.md into the repo
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
