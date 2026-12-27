// What one firm can recognise on the chain. Run: pnpm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { privateKeyToAccount } from "viem/accounts";
import { Book } from "./book.ts";
import { keysFrom, partnership } from "./keys.ts";

const owner = (n) => `0x${String(n).repeat(40)}`;
const firms = [1, 2, 3, 4].map((n) => ({ owner: owner(n), keys: keysFrom(`0x${`0${n}`.repeat(65)}`) }));
const [ada, bayo, chidi, dayo] = firms;
const accounts = firms.map((f, i) => ({ id: i + 1, owner: f.owner, wallet: f.keys.address, key: f.keys.publicKey, balance: "0x" }));
const wallet = (of, partner, n = 0, use = "invoice") => partnership(partner.keys, of.keys.publicKey)(use, n).theirs; // the wallet `of` uses with `partner`
const bill = (id, creditor, debtor, n = 0) => ({ id, poolId: 0, creditor: { wallet: wallet(creditor, debtor, n) }, debtor: { wallet: wallet(debtor, creditor, n) }, viewers: [] });
const poolBill = (id, supplier, member, n = 0) => ({ id, poolId: 1, creditor: { wallet: supplier.keys.address }, debtor: { wallet: wallet(member, supplier, n, "pool") }, viewers: [] });
const book = (firm, invoices, members = []) => new Book(firm && firm.keys).read(accounts, invoices, members);
const parties = (firm, inv, all = [inv]) => {
  const { creditor, debtor, mine } = book(firm, all).invoice(inv);
  return { creditor, debtor, mine };
};

test("the two firms on an invoice see each other", () => {
  const inv = bill(1, ada, bayo);
  assert.deepEqual(parties(ada, inv), { creditor: ada.owner, debtor: bayo.owner, mine: "creditor" });
  assert.deepEqual(parties(bayo, inv), { creditor: ada.owner, debtor: bayo.owner, mine: "debtor" });
});

test("everyone else sees two wallets that lead to no firm", () => {
  const inv = bill(1, ada, bayo);
  for (const seer of [chidi, null]) {
    assert.deepEqual(parties(seer, inv), { creditor: inv.creditor.wallet, debtor: inv.debtor.wallet, mine: undefined });
  }
});

test("a firm has the key of its own wallet on each invoice, also after it changed wallets", () => {
  const all = [bill(1, ada, bayo, 0), bill(2, bayo, ada, 1), bill(3, ada, bayo, 2)];
  const b = book(bayo, all);
  all.forEach((inv, i) => {
    const { mine, key } = b.invoice(inv);
    assert.equal(mine, ["debtor", "creditor", "debtor"][i]);
    assert.equal(privateKeyToAccount(key).address, inv[mine].wallet);
    assert.equal(key, partnership(bayo.keys, ada.keys.publicKey)("invoice", i).key);
  });
});

// Dayo can see Ada's wallet on the chain and bill it. Ada must not see that as a bill from a partner.
test("an invoice from an unknown wallet to one of my wallets is not mine", () => {
  const real = bill(1, ada, bayo);
  const fake = { ...real, id: 2, creditor: { wallet: owner(9) } };
  assert.equal(parties(bayo, fake, [real, fake]).mine, undefined);
  // nor one that pairs wallets of two different partners
  const mixed = { ...real, id: 3, creditor: { wallet: wallet(chidi, bayo) } };
  assert.equal(parties(bayo, mixed, [real, bill(4, chidi, bayo), mixed]).mine, undefined);
});

test("in a group buy the supplier is public, and only the supplier knows its buyers", () => {
  const inv = poolBill(1, ada, bayo);
  assert.deepEqual(parties(ada, inv), { creditor: ada.owner, debtor: bayo.owner, mine: "creditor" });
  assert.deepEqual(parties(bayo, inv), { creditor: ada.owner, debtor: bayo.owner, mine: "debtor" });
  assert.deepEqual(parties(chidi, inv), { creditor: ada.owner, debtor: inv.debtor.wallet, mine: undefined });
  const members = [wallet(bayo, ada, 0, "pool"), wallet(chidi, ada, 0, "pool")];
  assert.deepEqual(members.map((m) => book(ada, [], members).firm(m)), [bayo.owner, chidi.owner]);
  assert.deepEqual(members.map((m) => book(bayo, [], members).firm(m)), [bayo.owner, members[1]]);
  assert.deepEqual(members.map((m) => book(dayo, [], members).firm(m)), members);
});

test("a viewer knows who shared the invoice, and not who is on it", () => {
  const inv = { ...bill(1, ada, bayo), viewers: [wallet(chidi, ada, 1, "view")] };
  const seen = book(chidi, [inv]).invoice(inv);
  assert.equal(seen.mine, undefined);
  assert.equal(seen.sharedBy, ada.owner);
  assert.deepEqual(seen.viewers, [chidi.owner]);
  assert.equal(privateKeyToAccount(seen.key).address, inv.viewers[0]);
  assert.equal(seen.creditor, inv.creditor.wallet);
  // Ada shared it, so she can name the viewer. Bayo cannot.
  assert.deepEqual(book(ada, [inv]).invoice(inv).viewers, [chidi.owner]);
  assert.deepEqual(book(bayo, [inv]).invoice(inv).viewers, inv.viewers);
});

// Who may read an invoice is public. Dayo can copy that wallet onto an invoice of his own, with any amounts he likes.
test("a viewer copied onto another invoice does not make it look shared by a partner", () => {
  const real = { ...bill(1, ada, bayo), viewers: [book(ada, []).viewer(chidi.owner, 1)] };
  const fake = { ...bill(2, dayo, bayo), viewers: real.viewers };
  const b = book(chidi, [real, fake]);
  assert.equal(b.invoice(real).sharedBy, ada.owner);
  assert.equal(b.invoice(fake).sharedBy, undefined);
  assert.equal(b.invoice(fake).key, undefined);
});

test("two partners keep their wallets until one of them asks for new ones", () => {
  const pick = (all, fresh) => [book(ada, all), book(bayo, all)].map((b, i) => b.pick([bayo, ada][i].owner, "invoice", fresh).n);
  assert.deepEqual(pick([], false), [0, 0]);
  assert.deepEqual(pick([bill(1, ada, bayo, 0)], false), [0, 0]);
  assert.deepEqual(pick([bill(1, ada, bayo, 0)], true), [1, 1]);
  assert.deepEqual(pick([bill(1, ada, bayo, 0), bill(2, bayo, ada, 1)], false), [1, 1]);
});

test("a group buy joined again uses the same wallet, unless the buyer asks for a new one", () => {
  const joined = [wallet(ada, bayo, 0, "pool")];
  assert.deepEqual([false, true].map((fresh) => book(ada, [], joined).pick(bayo.owner, "pool", fresh).n), [0, 1]);
  assert.equal(book(ada, [poolBill(1, bayo, ada, 0)]).pick(bayo.owner, "pool", true).n, 1); // and after the pool billed it
});

// The supplier's name is public in a group buy. The same wallet on a private invoice would show who is on that one.
// Two firms that do all three for the first time at the same moment know nothing of each other's choice yet.
test("group buys and viewers get other wallets than private invoices, also when all happen at once", () => {
  const picks = [[ada, bayo], [bayo, ada]].flatMap(([me, partner]) => {
    const b = book(me, []);
    return [...["invoice", "pool"].map((line) => b.pick(partner.owner, line).theirs), b.viewer(partner.owner, 0)];
  });
  assert.equal(new Set(picks).size, 6);
});

test("the picked wallets are mine to sign with and my partner's to bill", () => {
  const { key, theirs } = book(ada, []).pick(bayo.owner, "invoice");
  assert.equal(privateKeyToAccount(key).address, wallet(ada, bayo));
  assert.equal(theirs, wallet(bayo, ada));
  assert.throws(() => book(ada, []).pick(owner(9), "invoice"), /no Netting account/);
});
