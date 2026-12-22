import { parseEventLogs, type Log } from "viem";
import { nettingAbi } from "./abi";
import { DEPLOY_BLOCK } from "./env";
import type { Trust } from "./graph";

export const PEER_SET_EVENT = nettingAbi.find((x) => x.type === "event" && x.name === "PeerSet")!;
const MAX_STEP = 4_999n; // public RPCs limit log ranges; a range is [at, at + step]

export type PeerRead = { trust: Trust; complete: boolean };

/**
 * Every firm's clearing peers, rebuilt from PeerSet events. The first call reads from the deploy
 * block; later calls read only new blocks. Cost grows with events, not with firms squared, and
 * no address can push another out. Calls run one at a time so events apply in order.
 * A failed range is halved down to one block (a range packed with events can exceed an RPC's log
 * limit), then the range grows back. If one block still fails, `complete` is false: the caller
 * must say the peers may be out of date. The next call retries from the same block.
 * Without NEXT_PUBLIC_DEPLOY_BLOCK it starts 40,000 blocks back and misses older grants: loops
 * then look blocked (never the reverse), and the contract still decides.
 */
export function peerIndex(getLogs: (fromBlock: bigint, toBlock: bigint) => Promise<Log[]>) {
  const peers = new Map<string, Set<string>>();
  let next: bigint | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const view = (): Trust => Object.fromEntries([...peers].map(([f, s]) => [f, [...s]]));

  async function scan(latest: bigint): Promise<PeerRead> {
    let at: bigint = next ?? (DEPLOY_BLOCK > 0n ? DEPLOY_BLOCK : latest > 40_000n ? latest - 40_000n : 0n);
    next = at;
    let step = MAX_STEP;
    while (at <= latest) {
      const to: bigint = at + step > latest ? latest : at + step;
      let logs: Log[];
      try {
        logs = await getLogs(at, to);
      } catch {
        if (step === 0n) return { trust: view(), complete: false };
        step /= 2n;
        continue;
      }
      for (const l of parseEventLogs({ abi: nettingAbi, logs, eventName: "PeerSet" })) {
        const firm = l.args.firm.toLowerCase();
        const set = peers.get(firm) ?? new Set<string>();
        if (l.args.on) set.add(l.args.peer.toLowerCase());
        else set.delete(l.args.peer.toLowerCase());
        peers.set(firm, set);
      }
      next = at = to + 1n;
      step = step * 2n + 1n > MAX_STEP ? MAX_STEP : step * 2n + 1n;
    }
    return { trust: view(), complete: true };
  }

  return (latest: bigint): Promise<PeerRead> => {
    const run = queue.then(() => scan(latest));
    queue = run.catch(() => undefined);
    return run;
  };
}
