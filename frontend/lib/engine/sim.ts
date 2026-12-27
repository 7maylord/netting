"use client";

/**
 * Demo mode: the contract rules of Netting.sol and GroupBuy.sol, run in the browser.
 * Amounts are kept apart from the public state and come out only through reveal*,
 * which applies the same "who may decrypt" rules as the contract ACL. A snapshot shows a firm
 * the names of its own partners only: every other invoice is between two wallets, as on the chain.
 * Waits stand in for browser encryption, the chain and the Zama relayer, so the flow feels the same.
 * State lives in localStorage, so a refresh keeps it.
 */
import { keccak256, slice, stringToHex, type Address } from "viem";
import type { Amounts, Invoice, Pool, Snapshot, Tier } from "../types";
import { InvoiceStatus, MemberState, PoolState } from "../types";
import { findLoops, pickRound } from "../graph";
import { ADA, BAYO, CHIDI, DEMO_FIRMS, MUSA, NGOZI } from "./demo";
import type { Engine, Step, Terms } from "./types";

const KEY = "netting.demo.v3"; // v3: hidden partners, accounts and automatic clearing
const DAY = 86_400;
const U = 1_000_000n; // 6 decimals
const MAX_ORDER = 1_000_000n;
const MAX_UNIT_PRICE = 1_000_000_000_000n;
const MAX_VIEWERS = 4;

type SimInvoice = Pick<Invoice, "id" | "creditor" | "debtor" | "dueDate" | "status" | "poolId" | "clears"> & {
  tag: string; // which pair of wallets these two firms use
  viewers: { firm: Address; by: Address }[];
  original: string;
  outstanding: string;
};
type SimPool = Omit<Pool, "tiers"> & {
  tiers: { minQty: string; unitPrice: string }[];
  orders: Record<string, string>;
  clears: Record<string, boolean>; // the supplier's choice and each member's
  tags: Record<string, string>;
};
type State = {
  offset: number; // seconds added to the real clock
  tags: number; // counts the new wallets that firms asked for
  invoices: SimInvoice[];
  pools: SimPool[];
  cycles: { id: number; ids: number[]; at: number; taken: string }[];
  balances: Record<string, string>; // accounts
  purses: Record<string, string>; // the firms' own wallets
};

const lc = (a: string) => a.toLowerCase();
const is = (a: string, b?: string | null) => lc(a) === lc(b ?? "");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The wallet a firm uses with a partner. Made up, but like the real ones it leads to no firm. */
const walletOf = (firm: string, partner: string, tag: string) => slice(keccak256(stringToHex([lc(firm), lc(partner), tag].join())), 0, 20) as Address;

class Refused extends Error {
  constructor(name: string, detail?: string) {
    super(`The contract refused: ${name}${detail ? ` (${detail})` : ""}.`);
  }
}

function seed(): State {
  const now = Math.floor(Date.now() / 1000);
  const allows = (f: Address) => f !== BAYO; // Bayo keeps clearing off until you turn it on
  const inv = (id: number, creditor: Address, debtor: Address, naira: number, days: number, status: InvoiceStatus): SimInvoice => ({
    id,
    creditor,
    debtor,
    tag: "0",
    dueDate: now + days * DAY,
    status,
    poolId: 0,
    viewers: [],
    clears: { creditor: allows(creditor), debtor: status === InvoiceStatus.Active && allows(debtor) },
    original: String(BigInt(naira) * U),
    outstanding: String(BigInt(naira) * U),
  });
  const pool = (id: number, supplier: Address, deadline: number, creditDays: number, tiers: [string, bigint][], orders: [Address, string][]): SimPool => {
    const each = <T,>(f: (m: Address, q: string) => T) => Object.fromEntries(orders.map(([m, q]) => [lc(m), f(m, q)]));
    return {
      id,
      supplier,
      deadline,
      creditDays,
      tierReached: 0,
      state: PoolState.Open,
      activeMembers: orders.length,
      nextToInvoice: 0,
      tiers: tiers.map(([minQty, price]) => ({ minQty, unitPrice: String(price * U) })),
      members: orders.map(([m]) => m),
      memberState: each(() => MemberState.Active),
      orders: each((_, q) => q),
      tags: each(() => "pool"),
      clears: { ...each(allows), [lc(supplier)]: allows(supplier) },
      invoiceOf: {},
    };
  };
  return {
    offset: 0,
    tags: 0,
    invoices: [
      inv(1, ADA, CHIDI, 4_000_000, 30, InvoiceStatus.Active),
      inv(2, MUSA, ADA, 3_000_000, 14, InvoiceStatus.Active),
      inv(3, CHIDI, MUSA, 2_500_000, 21, InvoiceStatus.Active),
      inv(4, ADA, NGOZI, 1_200_000, 25, InvoiceStatus.Active),
      inv(5, NGOZI, BAYO, 600_000, 18, InvoiceStatus.Active),
      inv(6, BAYO, ADA, 900_000, 20, InvoiceStatus.Active),
      inv(7, BAYO, CHIDI, 800_000, 12, InvoiceStatus.Proposed),
    ],
    pools: [
      pool(1, ADA, now + 3 * DAY, 30, [["500", 11_000n], ["1000", 10_000n], ["2000", 9_200n]], [[NGOZI, "350"], [BAYO, "300"]]),
      pool(2, MUSA, now - 3600, 14, [["20", 180_000n], ["50", 160_000n]], [[ADA, "30"], [NGOZI, "15"]]),
    ],
    cycles: [],
    balances: {
      [lc(ADA)]: String(6_000_000n * U),
      [lc(CHIDI)]: String(2_000_000n * U),
      [lc(MUSA)]: String(1_500_000n * U),
      [lc(NGOZI)]: String(3_000_000n * U),
      [lc(BAYO)]: String(1_000_000n * U),
    },
    purses: {},
  };
}

export class SimEngine implements Engine {
  kind = "sim" as const;
  private s: State;

  constructor() {
    this.s = this.load();
  }

  private load(): State {
    if (typeof window === "undefined") return seed();
    try {
      const raw = window.localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw) as State;
    } catch {
      /* fall through to a fresh seed */
    }
    return seed();
  }

  private save() {
    if (typeof window !== "undefined") window.localStorage.setItem(KEY, JSON.stringify(this.s));
  }

  private now() {
    return Math.floor(Date.now() / 1000) + this.s.offset;
  }

  private async tx(step: Step | undefined, label = "Sending the transaction") {
    step?.(label);
    await wait(650);
    step?.("Waiting for the block");
    await wait(450);
  }

  private async encrypting(step?: Step) {
    step?.("Encrypting in your browser");
    await wait(550);
  }

  private async decrypting(step?: Step) {
    step?.("Decrypting in your browser");
    await wait(700);
  }

  private inv(id: number) {
    const i = this.s.invoices.find((x) => x.id === id);
    if (!i) throw new Refused("UnknownInvoice", String(id));
    return i;
  }

  private pool(id: number) {
    const p = this.s.pools.find((x) => x.id === id);
    if (!p) throw new Refused("UnknownPool", String(id));
    return p;
  }

  private openPoolOrThrow(id: number) {
    const p = this.pool(id);
    if (p.state !== PoolState.Open) throw new Refused("BadState", `${id}, ${p.state}`);
    if (this.now() > p.deadline) throw new Refused("DeadlinePassed", String(id));
    return p;
  }

  private asInvoice(i: SimInvoice, me?: Address | null): Invoice {
    const mine = is(i.creditor, me) ? "creditor" : is(i.debtor, me) ? "debtor" : undefined;
    // the supplier of a group buy is public, its buyers are not
    const wallets = { creditor: i.poolId ? i.creditor : walletOf(i.creditor, i.debtor, i.tag), debtor: walletOf(i.debtor, i.creditor, i.tag) };
    return {
      id: i.id,
      creditor: mine ? i.creditor : wallets.creditor,
      debtor: mine ? i.debtor : wallets.debtor,
      wallets,
      dueDate: i.dueDate,
      status: i.status,
      poolId: i.poolId,
      viewers: i.viewers.map((v) => (is(v.firm, me) || is(v.by, me) ? v.firm : walletOf(v.firm, v.by, `view${i.id}`))),
      clears: { ...i.clears },
      mine,
      sharedBy: i.viewers.find((v) => is(v.firm, me))?.by,
      handle: i.outstanding, // no ciphertexts here, so the value stands in for its handle. Only the staleness check reads it.
    };
  }

  /** Only what the chain shows: no order sizes, and buyers' names for the supplier alone. */
  private asPool(p: SimPool, me?: Address | null): Pool {
    const { id, supplier, deadline, creditDays, tierReached, state, activeMembers, nextToInvoice } = p;
    const seen = (m: string) => (is(m, me) || is(supplier, me) ? m : walletOf(m, supplier, p.tags[lc(m)]));
    const rename = <T,>(r: Record<string, T>) => Object.fromEntries(Object.entries(r).map(([m, v]) => [lc(seen(m)), v]));
    return {
      id,
      supplier,
      deadline,
      creditDays,
      tierReached,
      state,
      activeMembers,
      nextToInvoice,
      members: p.members.map((m) => seen(m) as Address),
      memberState: rename(p.memberState),
      invoiceOf: rename(p.invoiceOf),
      tiers: p.tiers.map((t) => ({ minQty: BigInt(t.minQty), unitPrice: BigInt(t.unitPrice) })),
    };
  }

  async snapshot(me?: Address | null): Promise<Snapshot> {
    return {
      invoices: this.s.invoices.map((i) => this.asInvoice(i, me)),
      pools: this.s.pools.map((p) => this.asPool(p, me)),
      cycles: this.s.cycles.map(({ id, ids, at }) => ({ id, at, ids: [...ids] })),
      accounts: DEMO_FIRMS.map((f) => f.address),
      now: this.now(),
      balance: me ? this.s.balances[lc(me)] : undefined,
    };
  }

  // ---------------------------------------------------------------- decryption

  async revealInvoices(me: Address, ids: number[], step?: Step) {
    await this.decrypting(step);
    const out: Record<number, Amounts> = {};
    for (const id of ids) {
      const i = this.inv(id);
      const ok = [i.creditor, i.debtor, ...i.viewers.map((v) => v.firm)].some((a) => is(a, me));
      if (!ok) throw new Error(`You may not decrypt invoice #${id}. Only its two firms and viewers they add can.`);
      out[id] = { original: BigInt(i.original), outstanding: BigInt(i.outstanding), handle: i.outstanding };
    }
    return out;
  }

  async revealTaken(me: Address, cycles: number[], step?: Step) {
    await this.decrypting(step);
    const mine = this.s.cycles.filter((c) => cycles.includes(c.id) && c.ids.some((id) => is(this.inv(id).creditor, me)));
    return Object.fromEntries(mine.map((c) => [c.id, BigInt(c.taken)]));
  }

  async revealBalance(me: Address, step?: Step) {
    await this.decrypting(step);
    const handle = this.s.balances[lc(me)] ?? "0";
    return { value: BigInt(handle), handle };
  }

  async revealOrder(me: Address, poolId: number, member: Address, step?: Step) {
    await this.decrypting(step);
    const p = this.pool(poolId);
    const supplierAfter = is(p.supplier, me) && Boolean(p.invoiceOf[lc(member)]);
    if (!is(member, me) && !supplierAfter) {
      throw new Error("You may not decrypt this order. The member can; the supplier can only after the pool succeeds and the order is invoiced.");
    }
    return BigInt(p.orders[lc(member)] ?? "0");
  }

  // ---------------------------------------------------------------- account

  async openAccount() {
    /* every demo firm has one */
  }

  /** Moves `amount`, or nothing if there is less. */
  private move(from: Record<string, string>, to: Record<string, string>, me: Address, amount: bigint) {
    const have = BigInt(from[lc(me)] ?? "0");
    if (have < amount) return;
    from[lc(me)] = String(have - amount);
    to[lc(me)] = String(BigInt(to[lc(me)] ?? "0") + amount);
  }

  async faucet(me: Address, amount: bigint, step?: Step) {
    await this.tx(step, "Making test money");
    this.s.balances[lc(me)] = String(BigInt(this.s.balances[lc(me)] ?? "0") + amount);
    this.save();
  }

  async deposit(me: Address, amount: bigint, step?: Step) {
    await this.encrypting(step);
    await this.tx(step);
    this.move(this.s.purses, this.s.balances, me, amount);
    this.save();
  }

  async withdraw(me: Address, amount: bigint, step?: Step) {
    await this.encrypting(step);
    await this.tx(step);
    const have = BigInt(this.s.balances[lc(me)] ?? "0");
    this.move(this.s.balances, this.s.purses, me, amount < have ? amount : have);
    this.save();
  }

  // ---------------------------------------------------------------- invoices

  /** The wallets two firms use for this, or new ones. */
  private tagFor(last: string | undefined, fresh: boolean) {
    return fresh ? `new${++this.s.tags}` : (last ?? "0");
  }

  private bill(i: Omit<SimInvoice, "id" | "viewers" | "outstanding">) {
    const id = Math.max(0, ...this.s.invoices.map((x) => x.id)) + 1;
    this.s.invoices.push({ ...i, id, viewers: [], outstanding: i.original });
    return id;
  }

  async issue(me: Address, debtor: Address, amount: bigint, dueDate: number, terms: Terms, step?: Step) {
    if (is(debtor, me)) throw new Refused("SelfInvoice");
    if (amount <= 0n || amount >= 2n ** 64n) throw new Error("Enter an amount above zero.");
    await this.encrypting(step);
    await this.tx(step);
    const last = this.s.invoices.filter((i) => !i.poolId && [i.creditor, i.debtor].every((f) => is(f, me) || is(f, debtor))).at(-1);
    const id = this.bill({
      creditor: lc(me) as Address,
      debtor: lc(debtor) as Address,
      tag: this.tagFor(last?.tag, terms.fresh),
      dueDate,
      status: InvoiceStatus.Proposed,
      poolId: 0,
      clears: { creditor: terms.clears, debtor: false },
      original: String(amount),
    });
    this.save();
    return { id, handle: String(amount) };
  }

  private asDebtor(me: Address, id: number, status: InvoiceStatus) {
    const i = this.inv(id);
    if (!is(i.debtor, me)) throw new Refused("NotDebtor", String(id));
    if (i.status !== status) throw new Refused("BadStatus", `${id}, ${i.status}`);
    return i;
  }

  async accept(me: Address, id: number, clears: boolean, step?: Step) {
    const i = this.asDebtor(me, id, InvoiceStatus.Proposed);
    await this.encrypting(step);
    await this.tx(step);
    i.status = InvoiceStatus.Active;
    i.clears.debtor = clears;
    this.save();
  }

  async reject(me: Address, id: number, step?: Step) {
    const i = this.asDebtor(me, id, InvoiceStatus.Proposed);
    await this.tx(step);
    i.status = InvoiceStatus.Rejected;
    this.save();
  }

  async close(me: Address, id: number, step?: Step) {
    const i = this.inv(id);
    if (!is(i.creditor, me)) throw new Refused("NotCreditor", String(id));
    if (i.status !== InvoiceStatus.Active) throw new Refused("BadStatus", `${id}, ${i.status}`);
    await this.tx(step);
    i.status = InvoiceStatus.Closed;
    this.save();
  }

  async share(me: Address, id: number, viewer: Address, step?: Step) {
    const i = this.inv(id);
    if (!is(i.creditor, me) && !is(i.debtor, me)) throw new Refused("NotParty", String(id));
    if ([i.creditor, i.debtor, ...i.viewers.map((v) => v.firm)].some((f) => is(f, viewer))) throw new Refused("AlreadyViewer");
    if (i.viewers.length >= MAX_VIEWERS) throw new Refused("TooManyViewers", String(id));
    await this.tx(step);
    i.viewers.push({ firm: lc(viewer) as Address, by: lc(me) as Address });
    this.save();
  }

  async pay(me: Address, id: number, amount: bigint, step?: Step) {
    const i = this.asDebtor(me, id, InvoiceStatus.Active);
    await this.encrypting(step);
    await this.tx(step);
    const out = BigInt(i.outstanding);
    const want = amount < out ? amount : out;
    const bal = BigInt(this.s.balances[lc(me)] ?? "0");
    const moved = bal >= want ? want : 0n; // nothing moves when the account holds too little
    this.s.balances[lc(me)] = String(bal - moved);
    this.s.balances[lc(i.creditor)] = String(BigInt(this.s.balances[lc(i.creditor)] ?? "0") + moved);
    i.outstanding = String(out - moved);
    this.save();
  }

  // ---------------------------------------------------------------- clearing

  async setClearing(me: Address, ids: number[], on: boolean, step?: Step) {
    const list = ids.map((id) => this.inv(id));
    const other = list.find((i) => !is(i.creditor, me) && !is(i.debtor, me));
    if (other) throw new Refused("NotParty", String(other.id));
    await this.tx(step);
    list.forEach((i) => (i.clears[is(i.creditor, me) ? "creditor" : "debtor"] = on));
    this.save();
  }

  async checkLoops(step?: Step) {
    step?.("Looking for loops");
    await wait(700);
    const edges = this.s.invoices.filter((i) => i.status === InvoiceStatus.Active && i.clears.creditor && i.clears.debtor);
    const round = pickRound(findLoops(edges, this.s.cycles));
    for (const { ids } of round) {
      await this.tx(step, "Taking the smallest amount off, under encryption");
      const list = ids.map((id) => this.inv(id));
      const taken = list.map((i) => BigInt(i.outstanding)).reduce((a, b) => (b < a ? b : a));
      list.forEach((i) => (i.outstanding = String(BigInt(i.outstanding) - taken)));
      this.s.cycles.push({ id: this.s.cycles.length + 1, ids: [...ids], at: this.now(), taken: String(taken) });
      this.save();
    }
    return round.length;
  }

  // ---------------------------------------------------------------- group buy

  async openPool(me: Address, tiers: Tier[], deadline: number, creditDays: number, clears: boolean, step?: Step) {
    if (tiers.length === 0 || tiers.length > 3) throw new Refused("BadTiers");
    if (deadline <= this.now()) throw new Refused("BadDeadline");
    if (creditDays > 365) throw new Refused("BadCreditDays");
    tiers.forEach((t, n) => {
      if (t.minQty === 0n || t.unitPrice === 0n || t.unitPrice > MAX_UNIT_PRICE) throw new Refused("BadTiers");
      if (n > 0 && (t.minQty <= tiers[n - 1].minQty || t.unitPrice >= tiers[n - 1].unitPrice)) throw new Refused("BadTiers");
    });
    await this.tx(step);
    const id = this.s.pools.length + 1;
    this.s.pools.push({
      id,
      supplier: lc(me) as Address,
      deadline,
      creditDays,
      tierReached: 0,
      state: PoolState.Open,
      activeMembers: 0,
      nextToInvoice: 0,
      tiers: tiers.map((t) => ({ minQty: String(t.minQty), unitPrice: String(t.unitPrice) })),
      members: [],
      memberState: {},
      orders: {},
      tags: {},
      clears: { [lc(me)]: clears },
      invoiceOf: {},
    });
    this.save();
    return id;
  }

  async join(me: Address, poolId: number, qty: bigint, terms: Terms, step?: Step) {
    const p = this.openPoolOrThrow(poolId);
    if (is(p.supplier, me)) throw new Refused("SupplierCannotJoin", String(poolId));
    const st = p.memberState[lc(me)] ?? MemberState.None;
    if (st === MemberState.Active) throw new Refused("AlreadyMember");
    await this.encrypting(step);
    await this.tx(step);
    if (st === MemberState.None) p.members.push(lc(me) as Address);
    p.memberState[lc(me)] = MemberState.Active;
    p.activeMembers += 1;
    p.orders[lc(me)] = String(qty < MAX_ORDER ? qty : MAX_ORDER);
    p.clears[lc(me)] = terms.clears;
    p.tags[lc(me)] = this.tagFor(this.s.pools.filter((x) => is(x.supplier, p.supplier) && x.tags[lc(me)]).at(-1)?.tags[lc(me)] ?? "pool", terms.fresh);
    this.save();
  }

  async changeOrder(me: Address, poolId: number, qty: bigint, step?: Step) {
    const p = this.openPoolOrThrow(poolId);
    if (p.memberState[lc(me)] !== MemberState.Active) throw new Refused("NotMember");
    await this.encrypting(step);
    await this.tx(step);
    p.orders[lc(me)] = String(qty < MAX_ORDER ? qty : MAX_ORDER);
    this.save();
  }

  async cancelOrder(me: Address, poolId: number, step?: Step) {
    const p = this.openPoolOrThrow(poolId);
    if (p.memberState[lc(me)] !== MemberState.Active) throw new Refused("NotMember");
    await this.tx(step);
    p.memberState[lc(me)] = MemberState.Cancelled;
    p.activeMembers -= 1;
    this.save();
  }

  private total(p: SimPool) {
    return p.members
      .filter((m) => p.memberState[lc(m)] === MemberState.Active)
      .reduce((t, m) => t + BigInt(p.orders[lc(m)] ?? "0"), 0n);
  }

  async closePool(_me: Address, poolId: number, step?: Step) {
    const p = this.pool(poolId);
    if (p.state !== PoolState.Open) throw new Refused("BadState", `${poolId}, ${p.state}`);
    if (this.now() <= p.deadline) throw new Refused("DeadlineNotReached", String(poolId));
    step?.("Comparing the encrypted total with each tier");
    await wait(500);
    await this.tx(step);
    p.state = PoolState.Closing;
    this.save();
  }

  async finalizePool(_me: Address, poolId: number, step?: Step) {
    const p = this.pool(poolId);
    if (p.state !== PoolState.Closing) throw new Refused("BadState", `${poolId}, ${p.state}`);
    step?.("Public decryption of the tier only (KMS proof)");
    await wait(800);
    const total = this.total(p);
    let tier = 0;
    p.tiers.forEach((t, n) => {
      if (total >= BigInt(t.minQty)) tier = n + 1;
    });
    await this.tx(step);
    p.tierReached = tier;
    p.state = tier > 0 ? PoolState.Succeeded : PoolState.Failed;
    this.save();
    return tier;
  }

  async invoiceBatch(_me: Address, poolId: number, count: number, step?: Step) {
    const p = this.pool(poolId);
    if (p.state !== PoolState.Succeeded) throw new Refused("BadState", `${poolId}, ${p.state}`);
    step?.("Multiplying each sealed order by the tier price");
    await wait(400);
    await this.tx(step);
    const price = BigInt(p.tiers[p.tierReached - 1].unitPrice);
    let i = p.nextToInvoice;
    const end = Math.min(i + count, p.members.length);
    for (; i < end; i++) {
      const m = lc(p.members[i]);
      if (p.memberState[m] !== MemberState.Active) continue;
      p.invoiceOf[m] = this.bill({
        creditor: lc(p.supplier) as Address,
        debtor: m as Address,
        tag: p.tags[m],
        dueDate: p.deadline + p.creditDays * DAY,
        status: InvoiceStatus.Active,
        poolId,
        clears: { creditor: p.clears[lc(p.supplier)], debtor: p.clears[m] },
        original: String(BigInt(p.orders[m]) * price),
      });
    }
    p.nextToInvoice = i;
    this.save();
  }

  // ---------------------------------------------------------------- demo controls

  async advance(seconds: number) {
    this.s.offset += seconds;
    this.save();
  }

  async reset() {
    this.s = seed();
    this.save();
  }
}
