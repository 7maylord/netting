// Who gets test BNB, and how much. Run: pnpm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { giver, limiter, topUp } from "./gas.ts";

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

/** A pretend chain: every answer comes a moment later, and money has moved when `send` is done. */
const chain = (tank) => {
  const wallets = {};
  const later = () => new Promise((r) => setImmediate(r));
  return {
    left: () => tank,
    look: async (to) => (await later(), { price, has: wallets[to] ?? 0n, tank }),
    send: async (to, value) => {
      await later();
      if (to === "0xbad") throw new Error("rpc down");
      tank -= value;
      wallets[to] = (wallets[to] ?? 0n) + value;
    },
  };
};
const gift = topUp(1_000_000n, price, 0n);
const ask = (give, wallets) => Promise.allSettled(wallets.map((w) => give(w, 1_000_000n))).then((all) => all.map((r) => r.value ?? "failed"));

test("two requests for one wallet at the same moment fill it once", async () => {
  const c = chain(gift * 9n);
  assert.deepEqual(await ask(giver(c, 0n, () => true), ["0xa", "0xa", "0xa"]), ["sent", "enough", "enough"]);
  assert.equal(c.left(), gift * 8n);
});

// The same wallet pays for clearing. Without its reserve no loop is cleared for anyone.
test("many requests at the same moment cannot take what is kept for clearing", async () => {
  const c = chain(gift * 5n);
  assert.deepEqual(await ask(giver(c, gift * 2n, () => true), ["0xa", "0xb", "0xc", "0xd", "0xe"]), ["sent", "sent", "sent", "empty", "empty"]);
  assert.equal(c.left(), gift * 2n);
});

// Every request in the queue asks the chain, so a flood of them would make the firms behind it wait for minutes.
test("when many wait already, a request is refused at once", async () => {
  let looks = 0;
  const c = chain(gift * 99n);
  const give = giver({ ...c, look: (to) => (looks++, c.look(to)) }, 0n, () => true);
  const got = await ask(give, Array.from({ length: 50 }, (_, i) => `0x${i}`));
  assert.deepEqual([got.filter((x) => x === "sent").length, got.filter((x) => x === "busy").length], [20, 30]);
  assert.equal(looks, 20);
  assert.deepEqual(await ask(give, ["0xlater"]), ["sent"]);
});

// Firms try again when the chain does not answer. That must not lock them out once it does.
test("only a gift counts for the limit, not a request that failed or needed nothing", async () => {
  const give = giver(chain(gift * 9n), 0n, limiter(2, 1000));
  assert.deepEqual(await ask(give, ["0xa", "0xa", "0xa", "0xb", "0xc"]), ["sent", "enough", "enough", "sent", "busy"]);
  const c = chain(gift * 9n);
  let down = true;
  const later = giver({ ...c, look: (to) => (down ? Promise.reject(new Error("rpc down")) : c.look(to)) }, 0n, limiter(1, 1000));
  assert.deepEqual(await ask(later, ["0xa", "0xa"]), ["failed", "failed"]);
  down = false;
  assert.deepEqual(await ask(later, ["0xa"]), ["sent"]);
});

test("a gift that fails does not stop the next one", async () => {
  assert.deepEqual(await ask(giver(chain(gift * 9n), 0n, () => true), ["0xbad", "0xa"]), ["failed", "sent"]);
});

// It counts gifts, not people: a list of addresses or visitors here would tie a firm to its wallets.
test("a rush of requests is slowed down, and served again later", () => {
  let now = 0;
  const ok = limiter(3, 1000, () => now);
  assert.deepEqual([ok(), ok(), ok(), ok()], [true, true, true, false]);
  now = 1001;
  assert.equal(ok(), true);
});
