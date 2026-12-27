import { NextResponse } from "next/server";
import { isAddress, parseEther } from "viem";
import { serverClient } from "@/lib/server/chain";
import { giver, limiter } from "@/lib/server/gas";
import { inTurn, keyFrom, walletFrom } from "@/lib/server/wallet";

export const dynamic = "force-dynamic";

const MAX_GAS = 7_000_000n; // the largest transaction is a payment across two groups, 5.2 million
const wallet = () => walletFrom(keyFrom("CLEARER_PRIVATE_KEY"));
const give = giver(
  {
    look: async (address) => {
      const pc = serverClient();
      const [price, has, tank] = await Promise.all([pc.getGasPrice(), pc.getBalance({ address }), pc.getBalance({ address: wallet().account.address })]);
      return { price, has, tank };
    },
    send: (to, value) => inTurn(() => wallet().sendTransaction({ to, value, gas: 21_000n })), // enough for a wallet, not to run code at that address
  },
  parseEther("0.002"), // stays in the wallet for clearing loops
  limiter(60, 10 * 60_000),
);

/**
 * Test BNB for a wallet that Netting made in the browser. A firm cannot send it from its own wallet:
 * everyone would see which firm the new wallet belongs to. This route takes no cookie and writes
 * nothing down, so it cannot tell which firm asks either.
 */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { address?: unknown; gas?: unknown } | null;
  const address = String(b?.address ?? "");
  const gas = Number(b?.gas);
  if (!isAddress(address) || !Number.isInteger(gas) || gas < 21_000 || BigInt(gas) > MAX_GAS) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  try {
    const got = await give(address, BigInt(gas));
    if (got === "empty") return NextResponse.json({ error: "The wallet that pays for gas is empty. Tell the Netting team: it needs test BNB." }, { status: 503 });
    if (got === "busy") return NextResponse.json({ error: "Many firms are using Netting right now. Try again in a few minutes." }, { status: 429 });
    return NextResponse.json({ sent: got === "sent" });
  } catch (e) {
    const missing = e instanceof Error && e.message.startsWith("Set CLEARER_PRIVATE_KEY");
    return NextResponse.json({ error: missing ? "This site has no wallet that pays for gas yet." : "Could not send test BNB for gas. Try again." }, { status: missing ? 503 : 502 });
  }
}
