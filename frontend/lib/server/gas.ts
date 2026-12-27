import "server-only";

/** Room for a few more actions after this one, so that not every click asks for a top-up. */
const FLOOR = 3_000_000n;

/** What to send to a wallet that has `has`, so that it can pay for a transaction of `gas` units. */
export function topUp(gas: bigint, price: bigint, has: bigint) {
  const want = (gas * 3n) / 2n;
  const missing = (want > FLOOR ? want : FLOOR) * price - has;
  return missing > 0n ? missing : 0n;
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
