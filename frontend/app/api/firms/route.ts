import { NextResponse } from "next/server";
import { hasDb } from "@/lib/server/env";
import { sessionAddress } from "@/lib/server/session";
import { db } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";

/** Firm directory: wallet -> display name. Names are public by design; amounts never come here. */
export async function GET() {
  if (!hasDb()) return NextResponse.json({ firms: [], configured: false });
  const { data, error } = await db().from("firms").select("address, name, trade").order("name").limit(2000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ firms: data ?? [], configured: true });
}

export async function POST(req: Request) {
  if (!hasDb()) return NextResponse.json({ error: "The Netting server is not configured." }, { status: 503 });
  const me = await sessionAddress();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { name?: string; trade?: string } | null;
  const name = (body?.name ?? "").trim();
  const trade = (body?.trade ?? "").trim();
  if (name.length < 1 || name.length > 60 || trade.length > 60) {
    return NextResponse.json({ error: "A name is 1 to 60 characters; a trade up to 60." }, { status: 400 });
  }
  const { error } = await db()
    .from("firms")
    .upsert({ address: me, name, trade: trade || null, updated_at: new Date().toISOString() }, { onConflict: "address" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ address: me, name, trade: trade || undefined });
}
