import assert from "node:assert/strict";
import { test } from "node:test";
const { clearRound } = await import("./clearer.ts");

const inv = (id, debtor, creditor) => ({ id, debtor, creditor, status: 2, dueDate: 0, poolId: 0, viewers: [] });
const all = (...f) => Object.fromEntries(f.map((a) => [a, f.filter((b) => b !== a)]));
const graph = (over) => ({
  invoices: [inv(1, "0xa", "0xb"), inv(2, "0xb", "0xa"), inv(3, "0xc", "0xd"), inv(4, "0xd", "0xc")],
  trust: { ...all("0xa", "0xb"), ...all("0xc", "0xd") },
  cycles: [],
  peersComplete: true,
  ...over,
});
const quiet = () => {};
const sorted = (l) => l.map((ids) => [...ids].sort());

test("clears each loop once, and skips one that is already in the history", async () => {
  const sent = [];
  const r = await clearRound(graph({ cycles: [{ id: 1, ids: [2, 1] }] }), async (ids) => void sent.push(ids), quiet);
  assert.deepEqual(sorted(sent), [[3, 4]]);
  assert.deepEqual(r, { cleared: 1, failed: 0 });
});

// One firm can turn clearing off between the read and the send. The other firms must not wait for it.
test("a loop that reverts does not stop the next one, and is counted as failed", async () => {
  const sent = [];
  const send = async (ids) => {
    if (ids.includes(1)) throw new Error("NotTrusted");
    sent.push(ids);
  };
  assert.deepEqual(await clearRound(graph(), send, quiet), { cleared: 1, failed: 1 });
  assert.deepEqual(sorted(sent), [[3, 4]]);
});

// Without the full history the bot could pay gas to clear a dead loop again on every run.
test("sends nothing when the chain history is incomplete", async () => {
  const sent = [];
  await assert.rejects(clearRound(graph({ peersComplete: false }), async (ids) => void sent.push(ids), quiet), /history/);
  assert.deepEqual(sent, []);
});
