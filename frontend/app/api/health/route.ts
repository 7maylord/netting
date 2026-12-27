import { NextResponse } from "next/server";
import { ADDR, LIVE } from "@/lib/env";
import { hasDb } from "@/lib/server/env";

export const dynamic = "force-dynamic";

/** What is configured. Shows no secrets. */
export async function GET() {
  return NextResponse.json({ mode: LIVE ? "live" : "demo", contracts: ADDR, database: hasDb(), privy: Boolean(process.env.NEXT_PUBLIC_PRIVY_APP_ID), clearer: Boolean(process.env.CLEARER_PRIVATE_KEY) });
}
