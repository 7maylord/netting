import { NextResponse } from "next/server";
import { LIVE } from "@/lib/env";
import { clearNow } from "@/lib/server/clearing";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Finds and clears loops now. The site calls this after an invoice is accepted. It takes no input and
 * no cookie, and answers only with how many loops it cleared: anyone may call it, and learns nothing.
 */
export async function POST() {
  if (!LIVE) return NextResponse.json({ error: "Contract addresses are not set (Demo mode)." }, { status: 503 });
  try {
    const { cleared, failed } = await clearNow();
    return NextResponse.json({ cleared: cleared.length, failed });
  } catch (e) {
    const missing = e instanceof Error && e.message.startsWith("Set CLEARER_PRIVATE_KEY");
    return NextResponse.json({ error: missing ? "This site cannot open the sealed codes yet, so it finds no loops." : "Could not look for loops. Try again." }, { status: missing ? 503 : 502 });
  }
}
