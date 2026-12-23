/**
 * Clearing bot (CLR-6). Reads the public graph, picks one round of loops and clears each one.
 *   pnpm clear:once              needs CLEARER_PRIVATE_KEY, a wallet that holds only test BNB for gas
 *   pnpm clear:once --dry-run    prints the loops and sends nothing; needs no key
 * It never sees an amount, and `clear` cannot create or move value. Every run rebuilds its state from
 * chain events, so it keeps no checkpoint file.
 */
import { fileURLToPath } from "node:url";
import { nettingAbi } from "../lib/abi";
import { ADDR } from "../lib/env";
import { findLoops, pickRound } from "../lib/graph";
import { readGraph } from "../lib/server/chain";
import { send, walletFrom } from "./wallet";

type Graph = Awaited<ReturnType<typeof readGraph>>;

export async function clearRound(g: Graph, clear: (ids: number[]) => Promise<unknown>, log: (s: string) => void = console.log) {
  if (!g.peersComplete) throw new Error("The clearing history could not be fully read, so a cleared loop could be sent again. Try later.");
  const round = pickRound(findLoops(g.invoices, g.cycles, g.trust));
  log(`${g.invoices.length} invoices, ${g.cycles.length} loops cleared before, ${round.length} to clear now`);
  let cleared = 0;
  let failed = 0;
  for (const { ids } of round) {
    const name = ids.map((id) => `#${id}`).join(" -> ");
    try {
      const tx = await clear(ids);
      cleared++;
      log(`${name}: ${tx}`);
    } catch (e) {
      failed++;
      log(`${name}: failed. ${e instanceof Error ? ((e as { shortMessage?: string }).shortMessage ?? e.message) : e}`);
    }
  }
  return { cleared, failed };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const dry = process.argv.includes("--dry-run");
    const wallet = dry ? null : walletFrom("CLEARER_PRIVATE_KEY");
    const { failed } = await clearRound(await readGraph(), async (ids) =>
      wallet ? `cleared in ${(await send(wallet, ADDR.netting!, nettingAbi, "clear", [ids.map(BigInt)])).transactionHash}` : "dry run, not sent",
    );
    if (failed) process.exitCode = 1;
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  }
}
