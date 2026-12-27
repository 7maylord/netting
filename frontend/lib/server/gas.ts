import "server-only";
import type { Address } from "viem";
import { queue } from "./wallet";

/** Room for a few more actions after this one, so that not every click asks for a top-up. */
const FLOOR = 3_000_000n;

/** What to send to a wallet that has `has`, so that it can pay for a transaction of `gas` units. */
export function topUp(gas: bigint, price: bigint, has: bigint) {
  const want = (gas * 3n) / 2n;
  const missing = (want > FLOOR ? want : FLOOR) * price - has;
  return missing > 0n ? missing : 0n;
}

type Chain = {
  look: (to: Address) => Promise<{ price: bigint; has: bigint; tank: bigint }>;
  send: (to: Address, value: bigint) => Promise<unknown>; // done when it is on the chain
};

const QUEUE = 20; // requests that may wait, at about two seconds each

/**
 * Tops up wallets, and leaves `reserve` in the one that pays. One after another: requests at the same
 * moment would all see the balances from before the first gift.
 */
export function giver({ look, send }: Chain, reserve: bigint, allowed: () => boolean) {
  const next = queue();
  let waiting = 0;
  return async (to: Address, gas: bigint) => {
    if (waiting >= QUEUE) return "busy";
    waiting++;
    const give = async () => {
      const { price, has, tank } = await look(to);
      const value = topUp(gas, price, has);
      if (value === 0n) return "enough";
      if (tank < value + reserve) return "empty";
      if (!allowed()) return "busy";
      await send(to, value);
      return "sent";
    };
    return next(give).finally(() => void waiting--);
  };
}

/** At most `max` yes answers in `ms`. */
// ponytail: per server and for everyone together, enough for test money. Real money needs a paid relayer with its own rules.
export function limiter(max: number, ms: number, now: () => number = Date.now) {
  let times: number[] = [];
  return () => {
    times = times.filter((t) => t > now() - ms);
    if (times.length >= max) return false;
    times.push(now());
    return true;
  };
}
