// Run: pnpm test
import assert from "node:assert/strict";
import { test } from "node:test";
const { findLoops, pickRound } = await import("./graph.ts");
const { stillCurrent } = await import("./types.ts");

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

// A firm decrypts $150, then the other firm pays $100. Showing $150 as if it were current is wrong.
test("a decrypted amount is dropped once its ciphertext on chain has changed", () => {
  const read = { 1: { original: 400n, outstanding: 150n, handle: "0xaa" }, 2: { original: 9n, outstanding: 9n, handle: "0xbb" }, 3: { original: 5n, outstanding: 5n, handle: "0xcc" } };
  const now = [{ id: 1, handle: "0xdd" }, { id: 2, handle: "0xbb" }];
  assert.deepEqual(Object.keys(stillCurrent(read, now)), ["2", "3"]); // #3 was just issued: not in this snapshot yet
});
