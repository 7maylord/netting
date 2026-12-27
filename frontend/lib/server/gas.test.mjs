// Who gets test BNB, and how much. Run: pnpm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { limiter, topUp } from "./gas.ts";

const GWEI = 1_000_000_000n;
const price = GWEI / 10n; // BSC testnet

test("a wallet gets enough for its transaction, with room for a price rise", () => {
  const gets = topUp(5_200_000n, price, 0n);
  assert.ok(gets >= (5_200_000n * price * 5n) / 4n);
  assert.ok(gets <= 5_200_000n * price * 2n, "the wallet that pays must not be emptied by large gifts");
});

// Each gift is one more transaction from the wallet that pays, and a wait if the firm is quicker than it.
test("one gift lasts for a few invoices", () => {
  assert.ok(topUp(700_000n, price, 0n) >= 700_000n * price * 4n);
});

test("only what is missing is sent, and nothing when the wallet has enough", () => {
  const full = topUp(1_000_000n, price, 0n);
  assert.equal(topUp(1_000_000n, price, full / 2n), full - full / 2n);
  assert.equal(topUp(1_000_000n, price, full), 0n);
  assert.equal(topUp(1_000_000n, price, full * 9n), 0n);
});

// It counts gifts, not people: a list of addresses or visitors here would tie a firm to its wallets.
test("a rush of requests is slowed down, and served again later", () => {
  let now = 0;
  const ok = limiter(3, 1000, () => now);
  assert.deepEqual([ok(), ok(), ok(), ok()], [true, true, true, false]);
  now = 1001;
  assert.equal(ok(), true);
});
