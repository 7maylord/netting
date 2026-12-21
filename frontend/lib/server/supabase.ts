import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { serverEnv } from "./env";

let client: SupabaseClient | null = null;

/** Service-role client. Server only: it bypasses row-level security. */
export function db(): SupabaseClient {
  if (client) return client;
  const { supabaseUrl, supabaseServiceKey } = serverEnv();
  if (!supabaseUrl || !supabaseServiceKey) throw new Error("Supabase is not configured.");
  client = createClient(supabaseUrl, supabaseServiceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}
