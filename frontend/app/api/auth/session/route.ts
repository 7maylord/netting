import { NextResponse } from "next/server";
import { hasDb } from "@/lib/server/env";
import { endSession, sessionAddress } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ configured: hasDb(), address: hasDb() ? await sessionAddress() : null });
}

export async function DELETE() {
  await endSession();
  return NextResponse.json({ address: null });
}
