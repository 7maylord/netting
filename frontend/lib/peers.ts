import { parseEventLogs, type Log } from "viem";
import { nettingAbi } from "./abi";
import { DEPLOY_BLOCK } from "./env";
import type { Trust } from "./graph";
import type { Cycle } from "./types";

export const INDEX_EVENTS = nettingAbi.filter((x) => x.type === "event" && (x.name === "PeerSet" || x.name === "CycleCleared"));
const MAX_STEP = 4_999n; // public RPCs limit log ranges; a range is [at, at + step]
const OVERLAP = 100n; // about 45 s of blocks, read again each time: a lagging node can serve new logs late

export type PeerRead = { trust: Trust; cycles: Cycle[]; complete: boolean };

/**
 * Every firm's clearing peers and every cleared loop, rebuilt from PeerSet and CycleCleared events.
 * The first call reads from the deploy block; later calls read only new blocks. Cost grows with
 * events, not with firms squared, and no address can push another out. Calls run one at a time so
 * events apply in order.
 * A failed range is halved down to one block (a range packed with events can exceed an RPC's log
 * limit), then the range grows back. If one block still fails, `complete` is false: the caller
 * must say peers and cleared loops may be out of date. The next call retries from the same block.
 * Without NEXT_PUBLIC_DEPLOY_BLOCK it starts 40,000 blocks back and misses older grants: loops
 * then look blocked (never the reverse), and the contract still decides. It also misses older
 * cleared loops, which are then offered again.
 */
export function peerIndex(getLogs: (fromBlock: bigint, toBlock: bigint) => Promise<Log[]>) {
  const peers = new Map<string, Set<string>>();
  const cycles = new Map<number, Cycle>();
  let next: bigint | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const view = () => ({ trust: Object.fromEntries([...peers].map(([f, s]) => [f, [...s]])) as Trust, cycles: [...cycles.values()] });

  async function scan(latest: bigint): Promise<PeerRead> {
    next ??= DEPLOY_BLOCK > 0n ? DEPLOY_BLOCK : latest > 40_000n ? latest - 40_000n : 0n;
    let at: bigint = next > OVERLAP ? next - OVERLAP : 0n;
    let step = MAX_STEP;
    while (at <= latest) {
      const to: bigint = at + step > latest ? latest : at + step;
      let logs: Log[];
      try {
        logs = await getLogs(at, to);
      } catch {
        if (step === 0n) return { ...view(), complete: false };
        step /= 2n;
        continue;
      }
      for (const l of parseEventLogs({ abi: nettingAbi, logs, eventName: ["PeerSet", "CycleCleared"] })) {
        if (l.eventName === "CycleCleared") {
          const id = Number(l.args.cycleId);
          cycles.set(id, { id, ids: l.args.ids.map(Number), txHash: l.transactionHash ?? undefined });
          continue;
        }
        const firm = l.args.firm.toLowerCase();
        const set = peers.get(firm) ?? new Set<string>();
        if (l.args.on) set.add(l.args.peer.toLowerCase());
        else set.delete(l.args.peer.toLowerCase());
        peers.set(firm, set);
      }
      at = to + 1n;
      if (at > next) next = at;
      step = step * 2n + 1n > MAX_STEP ? MAX_STEP : step * 2n + 1n;
    }
    return { ...view(), complete: true };
  }

  return (latest: bigint): Promise<PeerRead> => {
    const run = queue.then(() => scan(latest));
    queue = run.catch(() => undefined);
    return run;
  };
}
