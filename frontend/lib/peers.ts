import { parseEventLogs, type Log } from "viem";
import { nettingAbi } from "./abi";
import { DEPLOY_BLOCK } from "./env";
import type { Trust } from "./graph";

export const PEER_SET_EVENT = nettingAbi.find((x) => x.type === "event" && x.name === "PeerSet")!;
const STEP = 4_999n; // public RPCs limit log ranges

/**
 * Every firm's clearing peers, rebuilt from PeerSet events. The first call reads from the deploy
 * block; later calls read only new blocks. Cost grows with events, not with firms squared, and
 * no address can push another out. Calls run one at a time so events apply in order.
 * If a range fails, the index keeps the ranges it finished and retries from there next call.
 * Without NEXT_PUBLIC_DEPLOY_BLOCK it starts 40,000 blocks back and misses older grants: loops
 * then look blocked (never the reverse), and the contract still decides.
 */
export function peerIndex(getLogs: (fromBlock: bigint, toBlock: bigint) => Promise<Log[]>) {
  const peers = new Map<string, Set<string>>();
  let next: bigint | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  async function scan(latest: bigint): Promise<Trust> {
    let at: bigint = next ?? (DEPLOY_BLOCK > 0n ? DEPLOY_BLOCK : latest > 40_000n ? latest - 40_000n : 0n);
    next = at;
    try {
      while (at <= latest) {
        const to: bigint = at + STEP > latest ? latest : at + STEP;
        const logs = await getLogs(at, to);
        for (const l of parseEventLogs({ abi: nettingAbi, logs, eventName: "PeerSet" })) {
          const firm = l.args.firm.toLowerCase();
          const set = peers.get(firm) ?? new Set<string>();
          if (l.args.on) set.add(l.args.peer.toLowerCase());
          else set.delete(l.args.peer.toLowerCase());
          peers.set(firm, set);
        }
        next = at = to + 1n;
      }
    } catch {
      /* keep what is applied; the next call resumes at `next` */
    }
    return Object.fromEntries([...peers].map(([f, s]) => [f, [...s]]));
  }

  return (latest: bigint): Promise<Trust> => {
    const run = queue.then(() => scan(latest));
    queue = run.catch(() => undefined);
    return run;
  };
}
