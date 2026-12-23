import { NextResponse } from "next/server";
import { LIVE } from "@/lib/env";
import { findLoops, pickRound } from "@/lib/graph";
import { readGraph } from "@/lib/server/chain";

export const dynamic = "force-dynamic";

/**
 * Loops that can be cleared now, found on the server from the public graph (no amounts).
 * The same algorithm as the browser and the clearer bot. Useful for a bot or a cron.
 */
export async function GET() {
  if (!LIVE) return NextResponse.json({ error: "Contract addresses are not set (Demo mode)." }, { status: 503 });
  try {
    const { invoices, trust, cycles, peersComplete } = await readGraph();
    const loops = findLoops(invoices, cycles, trust);
    return NextResponse.json({ loops, round: pickRound(loops), invoices: invoices.length, peersComplete });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
