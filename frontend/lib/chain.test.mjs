// What a firm sees when its connection or the node fails in the middle of an action. Run: pnpm test
// The node is a small server here that fails on demand. Everything else is the real code.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, test } from "node:test";
import { createPublicClient, encodeErrorResult, keccak256, parseAbi, parseTransaction } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { nettingAbi } from "./abi.ts";

const DROP = Symbol("the connection breaks");
const cases = {}; // contract address -> how the node behaves for its transactions
const sent = {}; // contract address -> every signed transaction that arrived
const taken = new Map(); // hash -> { to, block }, of what is on the chain
const hex = (n) => `0x${n.toString(16)}`;
const head = () => Math.floor(Date.now() / 450); // a new block every 0.45 s, as on BSC
const late = () => head() - 2; // the RPC service has many nodes: the one that answers about the state is behind the one with the receipts

const receipt = (hash) => ({ blockHash: `0x${"1".repeat(64)}`, blockNumber: hex(taken.get(hash).block), transactionHash: hash, transactionIndex: "0x0", logs: [], status: "0x1", type: "0x0", gasUsed: "0x5208", cumulativeGasUsed: "0x5208" });
const answers = {
  eth_chainId: () => "0x61",
  eth_blockNumber: () => hex(head()),
  eth_call: ([, at]) => { // the only view call here asks which block the answer is from
    const block = at === "latest" ? late() : Number(at);
    return block > late() ? { error: { code: -32000, message: "header not found" } } : `0x${block.toString(16).padStart(64, "0")}`;
  },
  eth_gasPrice: () => "0x5f5e100",
  eth_getBalance: () => "0xde0b6b3a7640000",
  eth_getTransactionCount: () => "0x0",
  eth_estimateGas: ([{ to }]) => cases[to].estimate?.() ?? "0x5208",
  eth_sendRawTransaction: ([raw]) => {
    const { to } = parseTransaction(raw);
    const n = (sent[to] ??= []).push(raw);
    const trouble = cases[to].send?.(n);
    if (trouble !== undefined && !trouble.arrived) return trouble;
    taken.set(keccak256(raw), { to, block: head() });
    return trouble?.arrived ?? keccak256(raw);
  },
  eth_getTransactionByHash: ([hash]) => (taken.has(hash) ? { ...receipt(hash), hash, nonce: "0x0", from: `0x${"2".repeat(40)}`, to: taken.get(hash).to, value: "0x0", gas: "0x5208", input: "0x" } : null),
  eth_getTransactionReceipt: ([hash]) => (taken.has(hash) ? cases[taken.get(hash).to].receipt?.() ?? receipt(hash) : null),
};
const node = createServer(async (req, res) => {
  let body = "";
  for await (const part of req) body += part;
  const { id, method, params } = JSON.parse(body);
  const out = answers[method] ? answers[method](params ?? []) : { error: { code: -32601, message: "the method does not exist" } };
  if (out === DROP) return req.socket.destroy();
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ jsonrpc: "2.0", id, ...(out?.error ? out : { result: out }) }));
});
await new Promise((up) => node.listen(0, "127.0.0.1", up));
after(() => node.close());
process.env.NEXT_PUBLIC_BSC_TESTNET_RPC = `http://127.0.0.1:${node.address().port}`;
const { publicClient, write } = await import("./chain.ts");
const { steady } = await import("./reads.ts");
const answeredFrom = (client) => client.readContract({ address: `0x${"c".repeat(40)}`, abi: parseAbi(["function getBlockNumber() view returns (uint256)"]), functionName: "getBlockNumber" });

let last = 0;
/** Closes an invoice from a partner wallet, on a contract of its own, with a node that fails as told. */
const act = (behaviour) => {
  const to = `0x${String(++last).padStart(40, "0")}`;
  cases[to] = behaviour;
  return { to, done: write(privateKeyToAccount(generatePrivateKey()), to, nettingAbi, "close", [1n]) };
};
const once = (trouble) => (n) => (n === 1 ? trouble : undefined);

test("actions on a bad connection", { concurrency: true }, async (t) => {
  await Promise.all([
    t.test("a transaction that did not arrive is sent again", async () => {
      const { to, done } = act({ send: once(DROP) });
      assert.equal((await done).status, "success");
      assert.equal(sent[to].length, 2);
    }),

    // The invoice exists, only the answer got lost. A second, new transaction would bill the partner twice.
    t.test("a transaction that did arrive is never made twice", async () => {
      const { to, done } = act({ send: (n) => (n === 1 ? { arrived: DROP } : { error: { code: -32000, message: "already known" } }) });
      assert.equal((await done).status, "success");
      assert.equal(new Set(sent[to]).size, 1);
    }),

    t.test("a node that is full for a moment gets it again", async () => {
      const { done } = act({ send: once({ error: { code: -32000, message: "txpool is full" } }) });
      assert.equal((await done).status, "success");
    }),

    t.test("a lost connection after sending is not a failed action", async () => {
      let asked = 0;
      const { to, done } = act({ receipt: () => (++asked <= 8 ? DROP : undefined) });
      assert.equal((await done).status, "success");
      assert.equal(sent[to].length, 1);
    }),

    // Else the page says that the new invoice does not exist, or shows the amount from before the payment.
    t.test("after an action, no answer is from before it", async () => {
      const { blockNumber } = await act({}).done;
      assert.ok((await answeredFrom(publicClient)) >= blockNumber);
    }),

    // An invoice is accepted in one browser, and then the server looks for loops.
    t.test("a new look at the chain sees what others did a moment ago", async () => {
      const newest = head();
      const other = createPublicClient({ transport: steady(process.env.NEXT_PUBLIC_BSC_TESTNET_RPC) });
      assert.ok((await answeredFrom(other)) >= BigInt(newest));
    }),

    t.test("when the answer never comes, the firm hears that it may have gone through", async () => {
      const { done } = act({ receipt: () => ({ error: { code: -32000, message: "no" } }) });
      await assert.rejects(done, /may have gone through/);
    }),

    t.test("also when the connection breaks each time it is sent", async () => {
      const { done } = act({ send: () => DROP });
      await assert.rejects(done, /may have gone through/);
    }),

    t.test("when the network refuses it, the firm reads why", async () => {
      const { done } = act({ send: () => ({ error: { code: -32000, message: "txpool is full" } }) });
      await assert.rejects(done, /txpool is full/);
    }),

    t.test("what the contract refuses is never sent, and the firm reads which rule it was", async () => {
      const { to, done } = act({ estimate: () => ({ error: { code: 3, message: "execution reverted", data: encodeErrorResult({ abi: nettingAbi, errorName: "NotParty", args: [1n] }) } }) });
      await assert.rejects(done, /The contract refused: NotParty/);
      assert.equal(sent[to], undefined);
    }),
  ]);
});
