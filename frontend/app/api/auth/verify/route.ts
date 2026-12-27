import { NextResponse } from "next/server";
import { verifyMessage, type Hex } from "viem";
import { ADDR } from "@/lib/env";
import { firmOf } from "@/lib/server/chain";
import { hasDb } from "@/lib/server/env";
import { signInMessage, startSession, takeNonce } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!hasDb()) return NextResponse.json({ error: "The Netting server is not configured." }, { status: 503 });
  const body = (await req.json().catch(() => null)) as { address?: string; message?: string; signature?: string } | null;
  const address = body?.address ?? "";
  const message = body?.message ?? "";
  const signature = body?.signature ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(address) || !/^0x[0-9a-fA-F]+$/.test(signature)) {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  // The message must be ours: same address, our one-time nonce, issued in the last 5 minutes.
  const nonce = await takeNonce();
  const issued = /\nIssued: (.+)$/.exec(message)?.[1] ?? "";
  const age = Date.now() - Date.parse(issued);
  if (!nonce || !(age >= 0 && age < 5 * 60_000) || message !== signInMessage(address, nonce, issued)) {
    return NextResponse.json({ error: "The sign-in message expired. Try again." }, { status: 401 });
  }
  const ok = await verifyMessage({ address: address as Hex, message, signature: signature as Hex }).catch(() => false);
  if (!ok) return NextResponse.json({ error: "The signature does not match the address." }, { status: 401 });
  // The app wallet signs, so the firm's own wallet does not have to. The chain says whose it is.
  const firm = ADDR.netting ? await firmOf(address as Hex) : null;
  if (!firm) return NextResponse.json({ error: "Open your account first." }, { status: 403 });
  await startSession(firm);
  return NextResponse.json({ address: firm.toLowerCase() });
}
