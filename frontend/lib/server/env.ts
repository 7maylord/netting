import "server-only";

/** Server settings, read at request time so the site builds without them. */
export function serverEnv() {
  return {
    supabaseUrl: process.env.SUPABASE_URL || "",
    supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || "",
    sessionSecret: process.env.SESSION_SECRET || "",
    rpc: process.env.BSC_TESTNET_RPC || process.env.NEXT_PUBLIC_BSC_TESTNET_RPC || "https://bsc-testnet.bnbchain.org",
  };
}

export const hasDb = () => {
  const e = serverEnv();
  return Boolean(e.supabaseUrl && e.supabaseServiceKey && e.sessionSecret.length >= 24);
};
