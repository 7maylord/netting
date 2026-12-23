// Run: pnpm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeAbiParameters, encodeEventTopics } from "viem";

process.env.NEXT_PUBLIC_DEPLOY_BLOCK = "1000";
const { findLoops } = await import("./graph.ts");
const { peerIndex } = await import("./peers.ts");
const { nettingAbi } = await import("./abi.ts");
const { stillCurrent } = await import("./types.ts");

const inv = (id, debtor, creditor) => ({ id, debtor, creditor, status: 2, dueDate: 0, poolId: 0, viewers: [] });
const ids = (loops) => loops.map((l) => [...l.ids].sort((a, b) => a - b));

// Clearing takes the minimum off every invoice, so one of them is 0 for good (balances never go
// up). Offering the same loop again costs gas and moves nothing.
test("a cleared loop is not offered again, whatever order its ids were cleared in", () => {
  const invoices = [inv(1, "0xa", "0xb"), inv(2, "0xb", "0xc"), inv(3, "0xc", "0xa")];
  assert.deepEqual(ids(findLoops(invoices, [])), [[1, 2, 3]]);
  assert.deepEqual(findLoops(invoices, [{ ids: [2, 3, 1] }]), []);
});

test("a new invoice makes a new loop, even between the same firms", () => {
  const invoices = [inv(1, "0xa", "0xb"), inv(2, "0xb", "0xc"), inv(3, "0xc", "0xa"), inv(4, "0xc", "0xa")];
  assert.deepEqual(ids(findLoops(invoices, [{ ids: [1, 2, 3] }])), [[1, 2, 4]]);
});

const cycleLog = (block, cycleId, list) => ({
  address: "0x0000000000000000000000000000000000000001",
  blockNumber: BigInt(block),
  transactionHash: `0x${"ab".repeat(32)}`,
  topics: encodeEventTopics({ abi: nettingAbi, eventName: "CycleCleared", args: { cycleId: BigInt(cycleId) } }),
  data: encodeAbiParameters([{ type: "uint256[]" }], [list.map(BigInt)]),
});

test("clearing history survives a failed read and a node that serves a block's logs late", async () => {
  const chain = [cycleLog(1010, 1, [1, 2, 3])];
  let down = false;
  const read = peerIndex(async (from, to) => {
    if (down) throw new Error("rpc down");
    return chain.filter((l) => l.blockNumber >= from && l.blockNumber <= to);
  });
  const seen = (r) => r.cycles.map((c) => [c.id, c.ids]);
  assert.deepEqual(seen(await read(1100n)), [[1, [1, 2, 3]]]);

  down = true;
  const failed = await read(1110n);
  assert.equal(failed.complete, false);
  assert.deepEqual(seen(failed), [[1, [1, 2, 3]]]); // a lost history would bring the loop back

  down = false;
  await read(1120n);
  chain.push(cycleLog(1119, 2, [4, 5])); // was missing when 1119 was first read
  assert.deepEqual(seen(await read(1121n)), [[1, [1, 2, 3]], [2, [4, 5]]]); // and #1 is not listed twice
});

// The first page load waits for this. One range at a time takes minutes once the contract is weeks old.
test("weeks of blocks are read many ranges at a time, and events still apply in block order", async () => {
  const chain = [cycleLog(60_000, 1, [1, 2]), cycleLog(4_500_000, 2, [3, 4])];
  let rounds = 0;
  let open = 0;
  const read = peerIndex(async (from, to) => {
    if (to - from >= 50_000n) throw new Error("exceed maximum block range: 50000");
    if (open++ === 0) rounds++;
    await new Promise((r) => setTimeout(r, from < 100_000n ? 5 : 0)); // the oldest range answers last
    open--;
    return chain.filter((l) => l.blockNumber >= from && l.blockNumber <= to);
  });
  const r = await read(4_600_000n); // about 24 days of BSC testnet
  assert.equal(r.complete, true);
  assert.deepEqual(r.cycles.map((c) => c.id), [1, 2]);
  assert.ok(rounds <= 12, `${rounds} rounds of requests`);
});

test("a range that fails in the middle of a round is read again, not skipped", async () => {
  const chain = [cycleLog(60_000, 1, [1, 2]), cycleLog(160_000, 2, [3, 4])];
  let failed = false;
  const read = peerIndex(async (from, to) => {
    if (!failed && from > 50_000n) {
      failed = true;
      throw new Error("rate limited");
    }
    return chain.filter((l) => l.blockNumber >= from && l.blockNumber <= to);
  });
  const r = await read(200_000n);
  assert.equal(r.complete, true);
  assert.deepEqual(r.cycles.map((c) => c.id), [1, 2]);
});

// A firm decrypts $150, then the other firm pays $100. Showing $150 as if it were current is wrong.
test("a decrypted amount is dropped once its ciphertext on chain has changed", () => {
  const read = { 1: { original: 400n, outstanding: 150n, handle: "0xaa" }, 2: { original: 9n, outstanding: 9n, handle: "0xbb" }, 3: { original: 5n, outstanding: 5n, handle: "0xcc" } };
  const now = [{ ...inv(1, "0xa", "0xb"), handle: "0xdd" }, { ...inv(2, "0xb", "0xc"), handle: "0xbb" }];
  assert.deepEqual(Object.keys(stillCurrent(read, now)), ["2", "3"]); // #3 was just issued: not in this snapshot yet
});
