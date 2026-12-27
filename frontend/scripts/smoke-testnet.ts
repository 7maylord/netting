/**
 * Smoke test on BSC testnet, with real FHE. It runs the site's own engine and routes as three firms in
 * three browsers would, and checks what each of them can see and what a stranger can.
 *   pnpm smoke      needs three test keys in .env.test.local (TEST_PK_A, TEST_PK_B, TEST_PK_C) and the
 *                   clearer's CLEARER_PRIVATE_KEY in .env.local, whose wallet pays the gas
 * The loop: A owes B 400, B owes C 300, C owes A 250. Clearing takes 250 off each. Then A pays B 100.
 * The group buy, at the same time: B orders 12 and C 9 from A. Together they reach the 20-bag price.
 */
import assert from "node:assert/strict";
import { node } from "@zama-fhe/sdk/node";
import type { Address, EIP1193Provider, Hex } from "viem";
import { POST as clearing } from "../app/api/clearing/route";
import { POST as gas } from "../app/api/gas/route";
import { host, publicClient, setActiveProvider, walletClientFor } from "../lib/chain";
import { LiveEngine } from "../lib/engine/live";
import { keysFrom, SECRET_MESSAGE } from "../lib/keys";
import { keyFrom, walletFrom } from "../lib/server/wallet";
import { InvoiceStatus, PoolState, type Snapshot } from "../lib/types";

const usd = (n: number) => BigInt(n) * 1_000_000n;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s  ${s}`);

// what a browser on the site would have
const wallets = ["TEST_PK_A", "TEST_PK_B", "TEST_PK_C"].map((env) => walletFrom(keyFrom(env)));
const walletOf = (a: Address) => wallets.find((w) => same(w.account.address, a))!;
const relayer = node();
host.fhe = async () => ({ relayer });
host.post = (path, body) => (path === "/api/gas" ? gas(new Request(`http://localhost${path}`, { method: "POST", body: JSON.stringify(body) })) : clearing());
setActiveProvider({
  on() {},
  removeListener() {},
  request: async ({ method, params }: { method: string; params?: unknown[] }) => {
    if (method === "personal_sign") return walletOf(params![1] as Address).signMessage({ message: { raw: params![0] as Hex } });
    if (method === "eth_sendTransaction") {
      const { from, to, data, gas } = params![0] as { from: Address; to: Address; data: Hex; gas: Hex };
      return walletOf(from).sendTransaction({ to, data, gas: BigInt(gas) });
    }
    return publicClient.request({ method, params } as never);
  },
} as unknown as EIP1193Provider);

const firms = await Promise.all(
  wallets.map(async (w, i) => {
    const me = w.account.address;
    const keys = keysFrom(await walletClientFor(me).signMessage({ account: me, message: SECRET_MESSAGE }));
    return { name: "ABC"[i], me, app: keys.address, engine: new LiveEngine(keys) };
  }),
);
type Firm = (typeof firms)[number];
const [A, B, C] = firms;
const stranger = new LiveEngine(null);
const soon = () => Math.floor(Date.now() / 1000);
const left = async (f: Firm, id: number) => (await f.engine.revealInvoices(f.me, [id]))[id].outstanding;
const invoice = (s: Snapshot, id: number) => s.invoices.find((i) => i.id === id)!;
const made: { by: Firm; id: number }[] = []; // to close at the end

await Promise.all(
  firms.map(async (f) => {
    const s = await f.engine.snapshot(f.me);
    if (s.accounts.some((a) => same(a, f.me))) return;
    await f.engine.openAccount(f.me);
    await f.engine.snapshot(f.me);
    log(`${f.name} opened its account`);
  }),
);
await Promise.all(firms.map((f) => f.engine.snapshot(f.me))); // so that each knows the other two
const start = await A.engine.revealBalance(A.me);
if (start.value < usd(500)) {
  await A.engine.faucet(A.me, usd(1000));
  assert.equal((await A.engine.revealBalance(A.me)).value, start.value + usd(1000), "test money");
  log("A got 1,000 of test money");
}

const deadline = soon() + 60;
const pool = (await A.engine.openPool(A.me, [{ minQty: 10n, unitPrice: usd(5) }, { minQty: 20n, unitPrice: usd(4) }], deadline, 30, false))!;
log(`A opened pool ${pool}`);

async function loop() {
  // the creditor of each is the debtor of the next
  const edges = [
    { debtor: A, creditor: B, amount: usd(400), after: usd(150) },
    { debtor: B, creditor: C, amount: usd(300), after: usd(50) },
    { debtor: C, creditor: A, amount: usd(250), after: 0n },
  ];
  const ids = await Promise.all(
    edges.map(async ({ creditor, debtor, amount }) => {
      const r = await creditor.engine.issue(creditor.me, debtor.me, amount, soon() + 30 * 86400, { clears: true, fresh: false });
      made.push({ by: creditor, id: r!.id });
      return r!.id;
    }),
  );
  log(`issued invoices ${ids.join(", ")}`);
  await Promise.all(edges.map((e, i) => e.debtor.engine.accept(e.debtor.me, ids[i], true)));
  log("accepted");
  assert.ok((await A.engine.checkLoops()) >= 1, "the bot must find the loop");
  log("the bot cleared the loop");

  const [seen, ...views] = await Promise.all([stranger.snapshot(), ...firms.map((f) => f.engine.snapshot(f.me))]);
  const cycle = seen.cycles.find((c) => c.ids.length === 3 && ids.every((id) => c.ids.includes(id)))!;
  assert.ok(cycle, "the loop is on the chain");
  const known = firms.flatMap((f) => [f.me, f.app]);
  await Promise.all(
    edges.flatMap((e, i) => {
      const { wallets: w, creditor, debtor, mine } = invoice(seen, ids[i]);
      assert.ok(!known.some((a) => same(a, w.creditor) || same(a, w.debtor)), "no public wallet is on an invoice");
      assert.deepEqual([creditor, debtor, mine], [w.creditor, w.debtor, undefined], "a stranger sees two wallets");
      return firms.map(async (f, k) => {
        const inv = invoice(views[k], ids[i]);
        if (f !== e.debtor && f !== e.creditor) {
          assert.equal(inv.mine, undefined);
          await assert.rejects(left(f, ids[i]), /Refused/, `${f.name} must not read invoice ${ids[i]}`);
          return;
        }
        assert.ok(same(inv.creditor, e.creditor.me) && same(inv.debtor, e.debtor.me), `${f.name} sees who is on invoice ${ids[i]}`);
        assert.equal(await left(f, ids[i]), e.after, `invoice ${ids[i]} read by ${f.name}`);
      });
    }),
  );
  await Promise.all(firms.map(async (f) => assert.equal((await f.engine.revealTaken(f.me, [cycle.id]))[cycle.id], usd(250), `${f.name} sees what the loop took`)));
  log("its two firms read 150, 50 and 0 left; the third is refused; a stranger sees only wallets");

  const both = () => Promise.all([A, B].map(async (f) => (await f.engine.revealBalance(f.me)).value));
  const [a, b] = await both();
  await A.engine.pay(A.me, ids[0], usd(100));
  assert.deepEqual([await left(B, ids[0]), ...(await both())], [usd(50), a - usd(100), b + usd(100)]);
  log("A paid B 100: 50 left, and both accounts moved by 100");

  await A.engine.withdraw(A.me, usd(10));
  await A.engine.deposit(A.me, usd(10));
  assert.equal((await A.engine.revealBalance(A.me)).value, a - usd(100));
  log("A took 10 out and paid it back in");

  await A.engine.share(A.me, ids[0], C.me);
  assert.ok(same(invoice(await C.engine.snapshot(C.me), ids[0]).sharedBy!, A.me), "C sees who shared it");
  assert.equal(await left(C, ids[0]), usd(50), "C may read it now");
  await B.engine.setClearing(B.me, ids.slice(0, 2), false);
  const s = await stranger.snapshot();
  assert.deepEqual([invoice(s, ids[0]).clears, invoice(s, ids[1]).clears], [{ creditor: false, debtor: true }, { creditor: true, debtor: false }]);
  log("A shared the invoice with C, and B turned clearing off on both of its invoices");
}

async function groupBuy() {
  await Promise.all([B.engine.join(B.me, pool, 12n, { clears: false, fresh: false }), C.engine.join(C.me, pool, 9n, { clears: false, fresh: false })]);
  log("B and C joined the pool");
  while ((await publicClient.getBlock()).timestamp <= deadline) await new Promise((r) => setTimeout(r, 1000));
  await B.engine.snapshot(B.me); // to know its wallet in the pool
  await B.engine.closePool(B.me, pool);
  assert.equal(await B.engine.finalizePool(B.me, pool), 2, "21 bags reach the second tier");
  await B.engine.invoiceBatch(B.me, pool, 20);
  log("the pool reached its second tier, and its orders are invoices");

  const [s, a, b, c] = await Promise.all([stranger.snapshot(), ...firms.map((f) => f.engine.snapshot(f.me))].map(async (x) => (await x).pools.find((p) => p.id === pool)!));
  assert.equal(s.state, PoolState.Succeeded);
  const names = (p: typeof s) => [B, C].map((f) => p.members.some((m) => same(m, f.me)));
  assert.deepEqual([s, a, b, c].map(names), [[false, false], [true, true], [true, false], [false, true]], "only the supplier sees every buyer");
  const [billB, billC] = [B, C].map((f) => a.invoiceOf[f.me.toLowerCase()]);
  made.push({ by: A, id: billB }, { by: A, id: billC });
  assert.deepEqual(await Promise.all([left(A, billB), left(B, billB), left(A, billC), left(C, billC)]), [usd(48), usd(48), usd(36), usd(36)]);
  assert.deepEqual(await Promise.all([B, C].map((f) => A.engine.revealOrder(A.me, pool, f.me))), [12n, 9n]);
  await assert.rejects(left(C, billB), /Refused/, "C must not read B's bill");
  log("A reads both orders and bills; each buyer reads its own only");
}

try {
  await Promise.all([loop(), groupBuy()]);
} finally {
  // One after the other for each firm: some of these invoices share a wallet.
  const closed = await Promise.all(
    firms.map(async (f) => {
      const s = await f.engine.snapshot(f.me);
      let n = 0;
      for (const { id } of made.filter((m) => m.by === f && invoice(s, m.id).status === InvoiceStatus.Active)) n += await f.engine.close(f.me, id).then(() => 1, () => 0);
      return n;
    }),
  );
  log(`closed ${closed.reduce((x, y) => x + y)} of ${made.length} invoices`);
}
log("PASS");
process.exit(0);
