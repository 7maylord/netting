import { NextResponse } from "next/server";
import { parseEventLogs, type Hex } from "viem";
import { nettingAbi } from "@/lib/abi";
import { ADDR } from "@/lib/env";
import { serverClient } from "@/lib/server/chain";
import { hasDb } from "@/lib/server/env";
import { db } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";

/** Log of cleared loops. Each entry is checked against the CycleCleared event in its receipt. */
export async function GET() {
  if (!hasDb()) return NextResponse.json({ runs: [], configured: false });
  const { data, error } = await db().from("clearing_runs").select("cycle_id, invoice_ids, tx_hash, cleared_by, cleared_at").order("cycle_id", { ascending: false }).limit(200);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ runs: data ?? [], configured: true });
}

export async function POST(req: Request) {
  if (!hasDb()) return NextResponse.json({ error: "The Netting server is not configured." }, { status: 503 });
  if (!ADDR.netting) return NextResponse.json({ error: "NEXT_PUBLIC_NETTING is not set." }, { status: 503 });
  const b = (await req.json().catch(() => null)) as { txHash?: string } | null;
  const hash = b?.txHash ?? "";
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) return NextResponse.json({ error: "Bad transaction hash." }, { status: 400 });
  const receipt = await serverClient().getTransactionReceipt({ hash: hash as Hex }).catch(() => null);
  if (!receipt || receipt.status !== "success") return NextResponse.json({ error: "No successful transaction with that hash." }, { status: 404 });
  const logs = parseEventLogs({ abi: nettingAbi, logs: receipt.logs, eventName: "CycleCleared" }).filter((l) => l.address.toLowerCase() === ADDR.netting!.toLowerCase());
  if (!logs.length) return NextResponse.json({ error: "That transaction cleared no loop." }, { status: 400 });
  const rows = logs.map((l) => ({
    cycle_id: Number(l.args.cycleId),
    invoice_ids: l.args.ids.map(Number),
    tx_hash: hash.toLowerCase(),
    cleared_by: receipt.from.toLowerCase(),
  }));
  const { error } = await db().from("clearing_runs").upsert(rows, { onConflict: "cycle_id" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ saved: rows.length });
}
