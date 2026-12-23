// Run: pnpm test. Node strips the types; the hook only adds the ".ts" that Next resolves by itself.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { encodeAbiParameters, encodeEventTopics } from "viem";

registerHooks({ resolve: (s, c, next) => next(/^\.\.?\/[^.]+$/.test(s) ? `${s}.ts` : s, c) });
process.env.NEXT_PUBLIC_DEPLOY_BLOCK = "1000";
const { findLoops } = await import("./graph.ts");
const { peerIndex } = await import("./peers.ts");
const { nettingAbi } = await import("./abi.ts");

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
