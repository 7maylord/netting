import { NextResponse } from "next/server";
import { ZAMA_RELAYER } from "@/lib/env";

/**
 * The first encryption in a browser needs two public files from Zama: the FHE public key and the CRS
 * (4.6 MB). Zama's bucket can send them at under 20 KB/s, so public/zama holds copies and this route
 * points the SDK at them. The SDK checks the bytes against Zama's KMSGeneration contract, so a wrong
 * copy is refused, never used.
 * If Zama publishes new files, their addresses pass through unchanged: slower, but it works.
 * To update a copy: save the new url's file as public/zama/<last part of the url>.bin and list it here.
 * Every other relayer call is redirected to Zama (next.config.ts).
 */
const COPIES = [
  "0400000000000000000000000000000000000000000000000000000000000003", // public key
  "0500000000000000000000000000000000000000000000000000000000000004", // CRS
];

export async function GET(req: Request) {
  try {
    const r = await fetch(`${ZAMA_RELAYER}/v2/keyurl`, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`Zama's relayer answered ${r.status}.`);
    const body = await r.json();
    for (const file of [body.response?.fheKeyInfo?.[0]?.fhePublicKey, body.response?.crs?.["2048"]]) {
      const id = COPIES.find((c) => file?.urls?.[0]?.endsWith(`/${c}`));
      if (id) file.urls = [new URL(`/zama/${id}.bin`, req.url).href];
    }
    return NextResponse.json(body);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
