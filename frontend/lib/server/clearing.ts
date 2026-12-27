import "server-only";
import type { Hex } from "viem";
import { nettingAbi } from "../abi";
import { ADDR } from "../env";
import { findLoops, pickRound, type Edge } from "../graph";
import { openCode } from "../keys";
import { readNetting, type ChainInvoice } from "../reads";
import { InvoiceStatus } from "../types";
import { serverClient } from "./chain";
import { keyFrom, send, walletFrom } from "./wallet";

/**
 * The clearing bot. It opens the sealed codes with its key, finds loops among them and sends each loop
 * to the contract, which checks it again under FHE. It sees that one code owes another. It never sees
 * an amount or which firm a code is, and `clear` cannot create or move value.
 * It keeps no state and no log: everything it needs is on the chain.
 */
export function openEdges(invoices: Pick<ChainInvoice, "id" | "status" | "creditor" | "debtor">[], key: Hex): Edge[] {
  return invoices.flatMap(({ id, status, creditor, debtor }) => {
    if (status !== InvoiceStatus.Active || !creditor.clears || !debtor.clears) return [];
    const [d, c] = [debtor, creditor].map((s) => openCode(key, s.wallet, s));
    return d && c ? [{ id, debtor: d, creditor: c }] : [];
  });
}

/** In another order each time: where the search runs into its limit, the next round looks at other invoices. */
const shuffled = <T>(list: T[]) =>
  list
    .map((x) => ({ x, at: Math.random() }))
    .sort((a, b) => a.at - b.at)
    .map(({ x }) => x);

const MOST = 20; // loops in one round. Each takes about two seconds, and the site has to answer within a minute.

type Graph = { invoices: number; edges: Edge[]; cycles: { ids: readonly number[] }[] };

export async function clearRound(g: Graph, clear: (ids: number[]) => Promise<unknown>, log: (s: string) => void = () => {}) {
  const round = shuffled(pickRound(findLoops(shuffled(g.edges), g.cycles.map((c) => ({ ids: [...c.ids] }))))).slice(0, MOST);
  log(`${g.invoices} invoices, ${g.cycles.length} loops cleared before, ${round.length} to clear now`);
  const cleared: number[][] = [];
  let failed = 0;
  for (const { ids } of round) {
    const name = ids.map((id) => `#${id}`).join(" -> ");
    try {
      const tx = await clear(ids);
      cleared.push(ids);
      log(`${name}: ${tx}`);
    } catch (e) {
      failed++;
      log(`${name}: failed. ${e instanceof Error ? ((e as { shortMessage?: string }).shortMessage ?? e.message) : e}`);
    }
  }
  return { cleared, failed };
}

/** Reads the chain and clears one round of loops. `dry` finds them and sends nothing. */
export async function clearOnce({ dry = false, log }: { dry?: boolean; log?: (s: string) => void } = {}) {
  if (!ADDR.netting) throw new Error("NEXT_PUBLIC_NETTING is not set.");
  const key = keyFrom("CLEARER_PRIVATE_KEY"); // also needed to open the codes
  const { invoices, cycles } = await readNetting(serverClient(), ADDR.netting);
  const wallet = walletFrom(key);
  return clearRound(
    { invoices: invoices.length, edges: openEdges(invoices, key), cycles },
    async (ids) => (dry ? "dry run, not sent" : `cleared in ${(await send(wallet, ADDR.netting!, nettingAbi, "clear", [ids.map(BigInt)])).transactionHash}`),
    log,
  );
}

/** Never runs `job` twice at once. A call during a run gets the result of one more run after it. */
export function onceMore<T>(job: () => Promise<T>): () => Promise<T> {
  let now: Promise<T> | null = null;
  let next: Promise<T> | null = null;
  const run = (): Promise<T> => {
    if (now) {
      return (next ??= now
        .catch(() => {})
        .then(() => {
          next = null;
          return run();
        }));
    }
    now = job();
    const done = () => void (now = null);
    now.then(done, done);
    return now;
  };
  return run;
}

// ponytail: one round at a time per server. Two servers at once could clear one loop twice: the second takes 0 and costs a little gas.
export const clearNow = onceMore(() => clearOnce());
