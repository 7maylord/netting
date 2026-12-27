// The clearing bot. Run: pnpm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { generatePrivateKey } from "viem/accounts";
import { keysFrom, partnership, publicKeyOf, sealCode } from "../keys.ts";
import { clearRound, onceMore, openEdges } from "./clearing.ts";

const bot = generatePrivateKey();
const [a, b, c] = ["01", "02", "03"].map((x) => keysFrom(`0x${x.repeat(65)}`));
const side = (firm, partner, clears = true, wallet = partnership(partner, firm.publicKey)("invoice", 0).theirs) => ({ wallet, clears, ...sealCode(firm.code, publicKeyOf(bot), wallet) });
const owes = (id, debtor, creditor, over = {}) => ({ id, status: 2, debtor: side(debtor, creditor), creditor: side(creditor, debtor), ...over });
const quiet = () => {};
const sorted = (l) => l.map((ids) => [...ids].sort());
const round = async (graph, clear) => {
  const sent = [];
  const result = await clearRound({ invoices: 0, cycles: [], ...graph }, clear ?? (async (ids) => void sent.push(ids)), quiet);
  return { sent: sorted(sent), result };
};

// This is what hides the firms and still finds loops: six wallets that share nothing on the chain.
test("the bot sees a loop between firms that use another wallet with each partner", async () => {
  const invoices = [owes(1, a, b), owes(2, b, c), owes(3, c, a)];
  assert.equal(new Set(invoices.flatMap((i) => [i.debtor.wallet, i.creditor.wallet])).size, 6);
  const edges = openEdges(invoices, bot);
  assert.deepEqual(edges[0], { id: 1, debtor: a.code, creditor: b.code });
  assert.deepEqual((await round({ edges })).sent, [[1, 2, 3]]);
});

test("an invoice takes part only while it is accepted and both sides allow it", () => {
  const off = [
    owes(1, a, b, { status: 1 }),
    owes(2, a, b, { status: 3 }),
    owes(3, a, b, { debtor: side(a, b, false) }),
    owes(4, a, b, { creditor: side(b, a, false) }),
  ];
  assert.deepEqual(openEdges([...off, owes(5, a, b)], bot).map((e) => e.id), [5]);
});

// Anyone can put anything on the chain. One bad invoice must not stop the clearing of all others.
test("an invoice with a code that cannot be opened is skipped", () => {
  const bad = owes(1, a, b);
  bad.debtor.codeKey = `0x${"ff".repeat(32)}`;
  assert.deepEqual(openEdges([bad, owes(2, a, b)], bot).map((e) => e.id), [2]);
});

const pairs = [
  { id: 1, debtor: "a", creditor: "b" },
  { id: 2, debtor: "b", creditor: "a" },
  { id: 3, debtor: "c", creditor: "d" },
  { id: 4, debtor: "d", creditor: "c" },
];

test("clears each loop once, and skips one that was cleared before", async () => {
  const { sent, result } = await round({ edges: pairs, cycles: [{ ids: [2, 1] }] });
  assert.deepEqual(sent, [[3, 4]]);
  assert.equal(result.cleared.length, 1);
  assert.equal(result.failed, 0);
});

// One firm can turn clearing off between the read and the send. The other firms must not wait for it.
test("a loop that reverts does not stop the next one, and is counted as failed", async () => {
  const sent = [];
  const { result } = await round({ edges: pairs }, async (ids) => {
    if (ids.includes(1)) throw new Error("ClearingOff");
    sent.push(ids);
  });
  assert.equal(result.failed, 1);
  assert.deepEqual(sorted(sent), [[3, 4]]);
});

// An invoice accepted while a round runs was not in what that round read, so it needs another one.
test("a call during a round starts one more round after it, shared by everyone who waits", async () => {
  let runs = 0;
  let free;
  const run = onceMore(async () => {
    runs++;
    await new Promise((r) => (free = r));
    return runs;
  });
  const first = run();
  const [second, third] = [run(), run()];
  await new Promise((r) => setImmediate(r));
  assert.equal(runs, 1, "two rounds at once would send the same loop twice");
  free();
  assert.equal(await first, 1);
  await new Promise((r) => setImmediate(r));
  free();
  assert.deepEqual(await Promise.all([second, third]), [2, 2]);
});

test("a round that fails does not block the next one", async () => {
  let runs = 0;
  const run = onceMore(async () => {
    if (++runs === 1) throw new Error("rpc down");
    return runs;
  });
  const [first, second] = [run(), run()];
  await assert.rejects(first, /rpc down/);
  assert.equal(await second, 2);
});
