import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const URL = "https://api.coingecko.com/api/v3/simple/price?ids=usd-coin&vs_currencies=ngn&include_last_updated_at=true";

/** The USDC price in naira from CoinGecko. Cached 5 minutes on the server, so visitors never hit its rate limit. */
export async function GET() {
  try {
    const r = await fetch(URL, { next: { revalidate: 300 } });
    if (!r.ok) throw new Error(`CoinGecko answered ${r.status}.`);
    const j = (await r.json()) as { "usd-coin"?: { ngn?: unknown; last_updated_at?: unknown } };
    const ngn = j["usd-coin"]?.ngn;
    const at = j["usd-coin"]?.last_updated_at;
    // untrusted answer: a positive, plausible number only
    if (typeof ngn !== "number" || !(ngn > 1 && ngn < 1_000_000)) throw new Error("CoinGecko gave no usable USDC/NGN price.");
    return NextResponse.json({ ngnPerUsd: ngn, at: typeof at === "number" ? at : null, source: "CoinGecko" });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
