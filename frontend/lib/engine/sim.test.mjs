// Demo mode follows the contract's rules. Run: pnpm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { ADA, BAYO, CHIDI, MUSA, NGOZI } from "./demo.ts";
import { SimEngine } from "./sim.ts";

globalThis.setTimeout = (f) => setImmediate(f); // no waiting
const U = 1_000_000n;
const names = { [ADA]: "Ada", [BAYO]: "Bayo", [CHIDI]: "Chidi", [MUSA]: "Musa", [NGOZI]: "Ngozi" };
const terms = { clears: true, fresh: false };
const find = async (e, me, id) => (await e.snapshot(me)).invoices.find((i) => i.id === id);
const left = async (e, me, id) => (await e.revealInvoices(me, [id]))[id].outstanding / U;

test("standing in one firm, you see names only on that firm's own invoices", async () => {
  const e = new SimEngine();
  for (const me of [ADA, BAYO, CHIDI, MUSA, NGOZI]) {
    for (const i of (await e.snapshot(me)).invoices) {
      const mine = i.creditor === me || i.debtor === me;
      assert.equal(Boolean(i.mine), mine);
      assert.deepEqual([i.creditor in names, i.debtor in names], [mine, mine], `invoice ${i.id} seen by ${names[me]}`);
    }
  }
});

test("a stranger sees the same wallets on an invoice whoever they are, and never a firm's address", async () => {
  const e = new SimEngine();
  const [a, b] = [await find(e, NGOZI, 1), await find(e, BAYO, 1)]; // Chidi owes Ada
  assert.deepEqual(a.wallets, b.wallets);
  assert.deepEqual([a.creditor, a.debtor], [a.wallets.creditor, a.wallets.debtor]);
  const all = (await e.snapshot(null)).invoices.flatMap((i) => [i.creditor, i.debtor]);
  assert.equal(new Set(all).size, all.length, "two invoices of one firm must not share a wallet unless the partner is the same");
});

test("two partners keep their wallets, and a firm can ask for new ones", async () => {
  const e = new SimEngine();
  const due = 2_000_000_000;
  const { id: same } = await e.issue(ADA, CHIDI, 5n * U, due, terms);
  const { id: fresh } = await e.issue(ADA, CHIDI, 5n * U, due, { ...terms, fresh: true });
  const { id: after } = await e.issue(CHIDI, ADA, 5n * U, due, terms);
  const [first, s, f, a] = await Promise.all([1, same, fresh, after].map((id) => find(e, null, id)));
  assert.deepEqual(s.wallets, first.wallets);
  assert.notEqual(f.wallets.creditor, first.wallets.creditor);
  assert.notEqual(f.wallets.debtor, first.wallets.debtor);
  assert.deepEqual([a.wallets.creditor, a.wallets.debtor], [f.wallets.debtor, f.wallets.creditor]);
});

test("looking for loops clears the smallest amount off each invoice in one, once", async () => {
  const e = new SimEngine();
  assert.equal(await e.checkLoops(), 1); // Chidi owes Ada 4m, Ada owes Musa 3m, Musa owes Chidi 2.5m
  assert.deepEqual([await left(e, ADA, 1), await left(e, ADA, 2), await left(e, CHIDI, 3)], [1_500_000n, 500_000n, 0n]);
  assert.equal(await e.checkLoops(), 0);
  assert.deepEqual(await e.revealTaken(ADA, [1]), { 1: 2_500_000n * U });
  assert.deepEqual(await e.revealTaken(NGOZI, [1]), {}, "only firms in the loop learn the amount");
});

test("a loop waits until every side in it allows clearing", async () => {
  const e = new SimEngine();
  await e.checkLoops();
  const mine = (await e.snapshot(BAYO)).invoices.filter((i) => i.mine);
  assert.ok(mine.every((i) => !i.clears[i.mine]), "Bayo starts with clearing off");
  await e.setClearing(BAYO, mine.map((i) => i.id), true);
  assert.equal(await e.checkLoops(), 1); // Ada owes Bayo 0.9m, Bayo owes Ngozi 0.6m, Ngozi owes Ada 1.2m
  assert.equal(await left(e, BAYO, 6), 300_000n);
  await assert.rejects(e.setClearing(CHIDI, [6], false), /NotParty/);
});

test("in a group buy only the supplier can name the buyers", async () => {
  const e = new SimEngine();
  await e.join(CHIDI, 1, 400n, terms);
  const seen = async (me) => (await e.snapshot(me)).pools.find((p) => p.id === 1).members.map((m) => names[m] ?? "?");
  assert.deepEqual(await seen(ADA), ["Ngozi", "Bayo", "Chidi"]);
  assert.deepEqual(await seen(CHIDI), ["?", "?", "Chidi"]);
  assert.deepEqual(await seen(MUSA), ["?", "?", "?"]);
});

test("the invoices of a group buy hide the buyer from everyone but the supplier", async () => {
  const e = new SimEngine();
  await e.closePool(ADA, 2); // Musa's pool: Ada ordered 30, Ngozi 15
  await e.finalizePool(ADA, 2);
  await e.invoiceBatch(ADA, 2, 10);
  const from = async (me) => (await e.snapshot(me)).invoices.filter((i) => i.poolId === 2).map((i) => `${names[i.debtor] ?? "?"} owes ${names[i.creditor] ?? "?"}`);
  assert.deepEqual(await from(MUSA), ["Ada owes Musa", "Ngozi owes Musa"]);
  assert.deepEqual(await from(NGOZI), ["? owes Musa", "Ngozi owes Musa"]);
  assert.deepEqual(await from(CHIDI), ["? owes Musa", "? owes Musa"]);
  assert.equal((await e.snapshot(MUSA)).pools[1].invoiceOf[NGOZI], 9);
});

test("a viewer reads the amounts and learns who shared them, not who is on the invoice", async () => {
  const e = new SimEngine();
  await assert.rejects(e.revealInvoices(NGOZI, [1]), /may not decrypt/);
  await e.share(ADA, 1, NGOZI);
  const i = await find(e, NGOZI, 1);
  assert.equal(i.sharedBy, ADA);
  assert.ok(!(i.creditor in names) && !(i.debtor in names));
  assert.equal(await left(e, NGOZI, 1), 4_000_000n);
  assert.deepEqual((await find(e, ADA, 1)).viewers, [NGOZI]);
  assert.ok(!((await find(e, CHIDI, 1)).viewers[0] in names), "Chidi sees that Ada shared it, not with whom");
});

test("a payment moves money between accounts, and nothing when the account holds too little", async () => {
  const e = new SimEngine();
  const money = async (f) => (await e.revealBalance(f)).value / U;
  await e.pay(CHIDI, 1, 1_500_000n * U);
  assert.deepEqual([await money(CHIDI), await money(ADA), await left(e, ADA, 1)], [500_000n, 7_500_000n, 2_500_000n]);
  await e.pay(CHIDI, 1, 600_000n * U);
  assert.deepEqual([await money(CHIDI), await left(e, ADA, 1)], [500_000n, 2_500_000n]);
});

test("money goes out to the firm's own wallet, at most the balance, and can come back", async () => {
  const e = new SimEngine();
  const money = async () => (await e.revealBalance(BAYO)).value / U;
  await e.withdraw(BAYO, 5_000_000n * U); // holds 1m
  assert.equal(await money(), 0n);
  await e.deposit(BAYO, 400_000n * U);
  assert.equal(await money(), 400_000n);
  await e.deposit(BAYO, 700_000n * U); // 600k left in the wallet: nothing moves
  assert.equal(await money(), 400_000n);
});
