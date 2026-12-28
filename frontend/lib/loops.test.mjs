// Run: pnpm test
import assert from "node:assert/strict";
import { test } from "node:test";
const { findLoops, pickRound } = await import("./graph.ts");
const { inOrder, stillCurrent, unnamed } = await import("./types.ts");

const owes = (id, debtor, creditor) => ({ id, debtor, creditor });
const ids = (loops) => loops.map((l) => [...l.ids].sort((a, b) => a - b));

// Clearing takes the minimum off every invoice, so one of them is 0 for good (balances never go
// up). Offering the same loop again costs gas and moves nothing.
test("a cleared loop is not offered again, whatever order its ids were cleared in", () => {
  const edges = [owes(1, "a", "b"), owes(2, "b", "c"), owes(3, "c", "a")];
  assert.deepEqual(ids(findLoops(edges, [])), [[1, 2, 3]]);
  assert.deepEqual(findLoops(edges, [{ ids: [2, 3, 1] }]), []);
});

test("a new invoice makes a new loop, even between the same firms", () => {
  const edges = [owes(1, "a", "b"), owes(2, "b", "c"), owes(3, "c", "a"), owes(4, "c", "a")];
  assert.deepEqual(ids(findLoops(edges, [{ ids: [1, 2, 3] }])), [[1, 2, 4]]);
});

// The contract checks that the creditor of each invoice is the debtor of the next one. Ids in
// another order are a false loop there: it clears 0 and the loop is lost.
test("a loop lists its invoices in the order the contract checks", () => {
  const edges = [owes(7, "c", "a"), owes(8, "a", "b"), owes(9, "b", "c")];
  const [loop] = findLoops(edges, []);
  const by = Object.fromEntries(edges.map((e) => [e.id, e]));
  loop.ids.forEach((id, i) => assert.equal(by[id].creditor, by[loop.ids[(i + 1) % loop.ids.length]].debtor));
});

test("one round uses each invoice once, short loops first", () => {
  const edges = [owes(1, "a", "b"), owes(2, "b", "a"), owes(3, "b", "c"), owes(4, "c", "a")];
  assert.deepEqual(ids(pickRound(findLoops(edges, []))), [[1, 2]]);
});

// Anyone can open accounts and accept their own invoices, so the graph can be built to stop the bot.
const all = (names, first) => names.flatMap((d) => names.filter((c) => c !== d).map((c) => [d, c])).map(([d, c], i) => owes(first + i, d, c));

test("a net of invoices that never closes does not hold up the search", () => {
  const firm = (layer, i) => `a${String(layer).padStart(2, "0")}-${i}`;
  const net = Array.from({ length: 11 * 9 }, (_, n) => owes(100 + n, firm(Math.floor(n / 9), n % 3), firm(Math.floor(n / 9) + 1, Math.floor(n / 3) % 3)));
  const start = performance.now();
  assert.deepEqual(ids(findLoops([...net, owes(1, "x", "y"), owes(2, "y", "x")], [])), [[1, 2]]);
  assert.ok(performance.now() - start < 500, `took ${Math.round(performance.now() - start)} ms`);
});

test("a party with thousands of loops does not hide the loop of two other firms", () => {
  const found = ids(findLoops([...all([..."abcdefgh"], 100), owes(1, "x", "y"), owes(2, "y", "x")], []));
  assert.ok(found.some((l) => l.join() === "1,2"));
});

test("a partner with thousands of invoices does not use up the search for a firm's other loops", () => {
  const many = Array.from({ length: 6000 }, (_, n) => owes(100 + n, "m", `n${n}`));
  const edges = [owes(1, "a", "m"), ...many, owes(2, "a", "b"), owes(3, "b", "c"), owes(4, "c", "a")];
  assert.deepEqual(ids(findLoops(edges, [])), [[2, 3, 4]]);
});

test("where there are too many loops to list, the short ones are found", () => {
  assert.equal(findLoops(all([..."abcdefgh"], 100), []).filter((l) => l.ids.length === 2).length, 28);
});

// A firm decrypts $150, then the other firm pays $100. Showing $150 as if it were current is wrong.
test("a decrypted amount is dropped once its ciphertext on chain has changed", () => {
  const read = { 1: { original: 400n, outstanding: 150n, handle: "0xaa" }, 2: { original: 9n, outstanding: 9n, handle: "0xbb" }, 3: { original: 5n, outstanding: 5n, handle: "0xcc" } };
  const now = [{ id: 1, handle: "0xdd" }, { id: 2, handle: "0xbb" }];
  assert.deepEqual(Object.keys(stillCurrent(read, now)), ["2", "3"]); // #3 was just issued: not in this snapshot yet
});

// Names were read once, when the page opened: a pool made after that stayed "Pool #2" for everyone who was already there.
test("a firm or a pool that appears later needs a look at the names", () => {
  const firms = { "0xada": { address: "0xAda", name: "Ada Rice Imports" } };
  const rice = { 1: { poolId: 1, product: "Rice", unit: "bag" } };
  assert.equal(unnamed({ accounts: ["0xAda"], pools: [{ id: 1 }] }, firms, rice), false);
  assert.equal(unnamed({ accounts: ["0xAda"], pools: [{ id: 1 }, { id: 2 }] }, firms, rice), true);
  assert.equal(unnamed({ accounts: ["0xAda", "0xMusa"], pools: [{ id: 1 }] }, firms, rice), true);
});

// Opening the site reads the chain twice at almost the same moment: without the firm's keys, then with them.
// When the first answer came last, the ledger of a firm with invoices said "No firm owes you yet".
test("what was read with the keys of before is never shown, even when it comes last", () => {
  const reads = inOrder();
  reads.from({ engine: "no keys", me: "Ada" });
  const before = reads.ask();
  reads.from(null); // Ada's keys are there, the engine for them is not yet
  assert.equal(before.current(), false);
  assert.equal(reads.ask(), null);
  reads.from({ engine: "Ada's keys", me: "Ada" });
  const now = reads.ask();
  assert.equal(now.current(), true);
  assert.equal(before.current(), false);
});

// The demo has one engine for all firms. After "Accept" and a quick switch, the next firm was shown the ledger of the
// one before, its balance, and even the size of its order, which a supplier must not see.
test("an action that ends after the firm was switched reads for the firm of now, and nothing it decrypted is kept", () => {
  const reads = inOrder();
  reads.from({ engine: "demo", me: "Chidi" });
  const before = reads.ask();
  reads.from({ engine: "demo", me: "Bayo" });
  assert.equal(before.current(), false);
  assert.equal(reads.ask().me, "Bayo"); // so Bayo sees what Chidi's action changed
  assert.equal(reads.isNow("Chidi"), false);
  assert.equal(reads.isNow("Bayo"), true);
});

// The read of every 15 seconds can start just before a payment and answer just after it. The payment would seem undone.
test("an answer is not shown after the answer to a later question", () => {
  const reads = inOrder();
  reads.from({ engine: "Ada's keys", me: "Ada" });
  const [early, late] = [reads.ask(), reads.ask()];
  assert.equal(late.current(), true);
  assert.equal(early.current(), false);
  assert.equal(late.current(), true); // still the newest one
});

test("an answer is shown although a later question is on its way: a slow connection must not leave the page empty", () => {
  const reads = inOrder();
  reads.from({ engine: "Ada's keys", me: "Ada" });
  const [early, late] = [reads.ask(), reads.ask()];
  assert.equal(early.current(), true);
  assert.equal(late.current(), true);
});
