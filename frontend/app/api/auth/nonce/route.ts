import { NextResponse } from "next/server";
import { hasDb } from "@/lib/server/env";
import { newNonce, signInMessage } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!hasDb()) return NextResponse.json({ error: "The Netting server is not configured." }, { status: 503 });
  const address = new URL(req.url).searchParams.get("address") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return NextResponse.json({ error: "Bad address." }, { status: 400 });
  const nonce = await newNonce();
  return NextResponse.json({ message: signInMessage(address, nonce, new Date().toISOString()) });
}
