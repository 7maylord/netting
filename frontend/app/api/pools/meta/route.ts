import { NextResponse } from "next/server";
import { groupBuyAbi } from "@/lib/abi";
import { ADDR } from "@/lib/env";
import { firmOf, serverClient } from "@/lib/server/chain";
import { hasDb } from "@/lib/server/env";
import { sessionAddress } from "@/lib/server/session";
import { db } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";

/** Product name and unit for a pool. Only the pool's supplier (checked on chain) can set them. */
export async function GET() {
  if (!hasDb()) return NextResponse.json({ meta: [], configured: false });
  const { data, error } = await db().from("pool_meta").select("pool_id, supplier, product, unit, note").order("pool_id").limit(2000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ meta: (data ?? []).map((r) => ({ poolId: r.pool_id, supplier: r.supplier, product: r.product, unit: r.unit, note: r.note ?? undefined })), configured: true });
}

export async function POST(req: Request) {
  if (!hasDb()) return NextResponse.json({ error: "The Netting server is not configured." }, { status: 503 });
  if (!ADDR.groupBuy) return NextResponse.json({ error: "NEXT_PUBLIC_GROUP_BUY is not set." }, { status: 503 });
  const me = await sessionAddress();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { poolId?: number; product?: string; unit?: string; note?: string } | null;
  const poolId = Number(b?.poolId);
  const product = (b?.product ?? "").trim();
  const unit = (b?.unit ?? "").trim() || "unit";
  const note = (b?.note ?? "").trim();
  if (!Number.isInteger(poolId) || poolId < 1 || !product || product.length > 80 || unit.length > 30 || note.length > 140) {
    return NextResponse.json({ error: "Bad pool details." }, { status: 400 });
  }
  const [supplier] = (await serverClient().readContract({ address: ADDR.groupBuy, abi: groupBuyAbi, functionName: "poolOf", args: [BigInt(poolId)] })) as readonly [`0x${string}`, ...unknown[]];
  if ((await firmOf(supplier))?.toLowerCase() !== me) return NextResponse.json({ error: "Only the pool's supplier can name it." }, { status: 403 });
  const { error } = await db().from("pool_meta").upsert({ pool_id: poolId, supplier: me, product, unit, note: note || null }, { onConflict: "pool_id" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ poolId, supplier: me, product, unit, note: note || undefined });
}
