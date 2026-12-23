"use client";

/**
 * Demo mode: the contract rules of Netting.sol and GroupBuy.sol, run in the browser.
 * Amounts are kept apart from the public state and come out only through reveal*,
 * which applies the same "who may decrypt" rules as the contract ACL. Waits stand in
 * for browser encryption, the chain and the Zama relayer, so the flow feels the same.
 * State lives in localStorage, so a refresh keeps it.
 */
import type { Address } from "viem";
import type { Amounts, Cycle, Invoice, Pool, Snapshot, Tier } from "../types";
import { InvoiceStatus, MemberState, PoolState } from "../types";
import { missingTrust } from "../graph";
import { ADA, BAYO, CHIDI, MUSA, NGOZI } from "./demo";
import type { ClearResult, Engine, Step } from "./types";

const KEY = "netting.demo.v2"; // v2: clearing peers replaced the global consent flag
const DAY = 86_400;
const U = 1_000_000n; // 6 decimals
const MAX_ORDER = 1_000_000n;
const MAX_UNIT_PRICE = 1_000_000_000_000n;
const MAX_CYCLE = 16;
const MAX_VIEWERS = 4;

type SimInvoice = Invoice & { original: string; outstanding: string };
type SimPool = Omit<Pool, "tiers"> & {
  tiers: { minQty: string; unitPrice: string }[];
  orders: Record<string, string>;
};
type State = {
  offset: number; // seconds added to the real clock
  invoices: SimInvoice[];
  pools: SimPool[];
  trust: Record<string, string[]>;
  cycles: Cycle[];
  cleared: Record<string, string>;
  balances: Record<string, string>;
  operators: Record<string, boolean>;
};

const lc = (a: string) => a.toLowerCase();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Refused extends Error {
  constructor(name: string, detail?: string) {
    super(`The contract refused: ${name}${detail ? ` (${detail})` : ""}.`);
  }
}

function seed(): State {
  const now = Math.floor(Date.now() / 1000);
  const inv = (id: number, creditor: Address, debtor: Address, naira: number, days: number, status: InvoiceStatus, poolId = 0): SimInvoice => ({
    id,
    creditor,
    debtor,
    dueDate: now + days * DAY,
    status,
    poolId,
    viewers: [],
    original: String(BigInt(naira) * U),
    outstanding: String(BigInt(naira) * U),
  });
  return {
    offset: 0,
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
      {
        id: 1,
        supplier: ADA,
        deadline: now + 3 * DAY,
        creditDays: 30,
        tierReached: 0,
        state: PoolState.Open,
        activeMembers: 2,
        nextToInvoice: 0,
        tiers: [
          { minQty: "500", unitPrice: String(11_000n * U) },
          { minQty: "1000", unitPrice: String(10_000n * U) },
          { minQty: "2000", unitPrice: String(9_200n * U) },
        ],
        members: [NGOZI, BAYO],
        memberState: { [lc(NGOZI)]: MemberState.Active, [lc(BAYO)]: MemberState.Active },
        orders: { [lc(NGOZI)]: "350", [lc(BAYO)]: "300" },
        invoiceOf: {},
      },
      {
        id: 2,
        supplier: MUSA,
        deadline: now - 3600,
        creditDays: 14,
        tierReached: 0,
        state: PoolState.Open,
        activeMembers: 2,
        nextToInvoice: 0,
        tiers: [
          { minQty: "20", unitPrice: String(180_000n * U) },
          { minQty: "50", unitPrice: String(160_000n * U) },
        ],
        members: [ADA, NGOZI],
        memberState: { [lc(ADA)]: MemberState.Active, [lc(NGOZI)]: MemberState.Active },
        orders: { [lc(ADA)]: "30", [lc(NGOZI)]: "15" },
        invoiceOf: {},
      },
    ],
    // Four demo firms accept each other; Bayo accepts nobody yet.
    trust: Object.fromEntries([ADA, CHIDI, MUSA, NGOZI].map((f, _, all) => [lc(f), all.filter((g) => g !== f).map(lc)])),
    cycles: [],
    cleared: {},
    balances: {
      [lc(ADA)]: String(6_000_000n * U),
      [lc(CHIDI)]: String(2_000_000n * U),
      [lc(MUSA)]: String(1_500_000n * U),
      [lc(NGOZI)]: String(3_000_000n * U),
      [lc(BAYO)]: String(1_000_000n * U),
    },
    operators: {},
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
    step?.("Asking the Zama relayer to re-encrypt for your key");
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

  // No ciphertexts here, so the value itself stands in for its handle. Only the staleness check reads it.
  async snapshot(me?: Address | null): Promise<Snapshot> {
    return {
      invoices: this.s.invoices.map((i) => ({
        id: i.id,
        creditor: i.creditor,
        debtor: i.debtor,
        dueDate: i.dueDate,
        status: i.status,
        poolId: i.poolId,
        viewers: [...i.viewers],
        handle: i.outstanding,
      })),
      pools: this.s.pools.map((p) => ({
        id: p.id,
        supplier: p.supplier,
        deadline: p.deadline,
        creditDays: p.creditDays,
        tierReached: p.tierReached,
        state: p.state,
        activeMembers: p.activeMembers,
        nextToInvoice: p.nextToInvoice,
        members: [...p.members],
        memberState: { ...p.memberState },
        invoiceOf: { ...p.invoiceOf },
        tiers: p.tiers.map((t) => ({ minQty: BigInt(t.minQty), unitPrice: BigInt(t.unitPrice) })),
      })),
      trust: Object.fromEntries(Object.entries(this.s.trust).map(([f, p]) => [f, [...p]])),
      cycles: this.s.cycles.map((c) => ({ ...c, ids: [...c.ids] })),
      now: this.now(),
      mine: me ? { cleared: this.s.cleared[lc(me)] ?? "0", balance: this.s.balances[lc(me)] ?? "0" } : undefined,
    };
  }

  // ---------------------------------------------------------------- decryption

  async revealInvoices(me: Address, ids: number[], step?: Step) {
    await this.decrypting(step);
    const out: Record<number, Amounts> = {};
    for (const id of ids) {
      const i = this.inv(id);
      const ok = [i.creditor, i.debtor, ...i.viewers].some((a) => lc(a) === lc(me));
      if (!ok) throw new Error(`You may not decrypt invoice #${id}. Only its two firms and viewers they add can.`);
      out[id] = { original: BigInt(i.original), outstanding: BigInt(i.outstanding), handle: i.outstanding };
    }
    return out;
  }

  async revealCleared(me: Address, step?: Step) {
    await this.decrypting(step);
    const handle = this.s.cleared[lc(me)] ?? "0";
    return { value: BigInt(handle), handle };
  }

  async revealBalance(me: Address, step?: Step) {
    await this.decrypting(step);
    const handle = this.s.balances[lc(me)] ?? "0";
    return { value: BigInt(handle), handle };
  }

  async revealOrder(me: Address, poolId: number, member: Address, step?: Step) {
    await this.decrypting(step);
    const p = this.pool(poolId);
    const mine = lc(me) === lc(member);
    const supplierAfter = lc(me) === lc(p.supplier) && Boolean(p.invoiceOf[lc(member)]);
    if (!mine && !supplierAfter) {
      throw new Error("You may not decrypt this order. The member can; the supplier can only after the pool succeeds and the order is invoiced.");
    }
    return BigInt(p.orders[lc(member)] ?? "0");
  }

  // ---------------------------------------------------------------- firm

  async setPeers(me: Address, peers: string[], on: boolean, step?: Step) {
    await this.tx(step);
    const cur = new Set(this.s.trust[lc(me)] ?? []);
    peers.forEach((p) => (on ? cur.add(lc(p)) : cur.delete(lc(p))));
    this.s.trust[lc(me)] = [...cur];
    this.save();
  }

  async faucet(me: Address, amount: bigint, step?: Step) {
    if (amount > 1_000_000_000n * U) throw new Refused("FaucetLimit");
    await this.tx(step, "Minting test tokens");
    this.s.balances[lc(me)] = String(BigInt(this.s.balances[lc(me)] ?? "0") + amount);
    this.save();
  }

  // ---------------------------------------------------------------- invoices

  async issue(me: Address, debtor: Address, amount: bigint, dueDate: number, step?: Step) {
    if (lc(debtor) === lc(me)) throw new Refused("SelfInvoice");
    if (amount <= 0n || amount >= 2n ** 64n) throw new Error("Enter an amount above zero.");
    await this.encrypting(step);
    await this.tx(step);
    const id = Math.max(0, ...this.s.invoices.map((i) => i.id)) + 1;
    this.s.invoices.push({
      id,
      creditor: lc(me) as Address,
      debtor: lc(debtor) as Address,
      dueDate,
      status: InvoiceStatus.Proposed,
      poolId: 0,
      viewers: [],
      original: String(amount),
      outstanding: String(amount),
    });
    this.save();
    return { id, handle: String(amount) };
  }

  async accept(me: Address, id: number, step?: Step) {
    const i = this.inv(id);
    if (lc(me) !== lc(i.debtor)) throw new Refused("NotDebtor", String(id));
    if (i.status !== InvoiceStatus.Proposed) throw new Refused("BadStatus", `${id}, ${i.status}`);
    await this.tx(step);
    i.status = InvoiceStatus.Active;
    this.save();
  }

  async reject(me: Address, id: number, step?: Step) {
    const i = this.inv(id);
    if (lc(me) !== lc(i.debtor)) throw new Refused("NotDebtor", String(id));
    if (i.status !== InvoiceStatus.Proposed) throw new Refused("BadStatus", `${id}, ${i.status}`);
    await this.tx(step);
    i.status = InvoiceStatus.Rejected;
    this.save();
  }

  async close(me: Address, id: number, step?: Step) {
    const i = this.inv(id);
    if (lc(me) !== lc(i.creditor)) throw new Refused("NotCreditor", String(id));
    if (i.status !== InvoiceStatus.Active) throw new Refused("BadStatus", `${id}, ${i.status}`);
    await this.tx(step);
    i.status = InvoiceStatus.Closed;
    this.save();
  }

  async share(me: Address, id: number, viewer: Address, step?: Step) {
    const i = this.inv(id);
    if (lc(me) !== lc(i.creditor) && lc(me) !== lc(i.debtor)) throw new Refused("NotParty", String(id));
    if (lc(viewer) === lc(i.creditor) || lc(viewer) === lc(i.debtor) || i.viewers.some((v) => lc(v) === lc(viewer))) {
      throw new Refused("AlreadyViewer");
    }
    if (i.viewers.length >= MAX_VIEWERS) throw new Refused("TooManyViewers", String(id));
    await this.tx(step);
    i.viewers.push(lc(viewer) as Address);
    this.save();
  }

  async pay(me: Address, id: number, amount: bigint, step?: Step) {
    const i = this.inv(id);
    if (lc(me) !== lc(i.debtor)) throw new Refused("NotDebtor", String(id));
    if (i.status !== InvoiceStatus.Active) throw new Refused("BadStatus", `${id}, ${i.status}`);
    if (!this.s.operators[lc(me)]) {
      await this.tx(step, "Letting Netting move your tokens (operator)");
      this.s.operators[lc(me)] = true;
    }
    await this.encrypting(step);
    await this.tx(step);
    const out = BigInt(i.outstanding);
    const want = amount < out ? amount : out;
    const bal = BigInt(this.s.balances[lc(me)] ?? "0");
    const moved = bal >= want ? want : 0n; // ERC-7984 moves 0 when the balance is too low
    this.s.balances[lc(me)] = String(bal - moved);
    this.s.balances[lc(i.creditor)] = String(BigInt(this.s.balances[lc(i.creditor)] ?? "0") + moved);
    i.outstanding = String(out - moved);
    this.save();
  }

  // ---------------------------------------------------------------- clearing

  async clear(_me: Address, ids: number[], step?: Step): Promise<ClearResult> {
    const k = ids.length;
    if (k < 2 || k > MAX_CYCLE) throw new Refused("BadLength", String(k));
    const list = ids.map((id, n) => {
      if (ids.slice(0, n).includes(id)) throw new Refused("DuplicateInvoice", String(id));
      return this.inv(id);
    });
    list.forEach((a, n) => {
      if (a.status !== InvoiceStatus.Active) throw new Refused("BadStatus", `${a.id}, ${a.status}`);
      const b = list[(n + 1) % k];
      if (lc(a.creditor) !== lc(b.debtor)) throw new Refused("NotACycle", String(n));
    });
    const untrusted = Object.entries(missingTrust(list.map((a) => a.creditor), this.s.trust))[0];
    if (untrusted) throw new Refused("NotTrusted", `${untrusted[0]}, ${untrusted[1][0]}`);
    step?.("Finding the smallest amount under encryption");
    await wait(500);
    await this.tx(step);
    const m = list.reduce((min, a) => (BigInt(a.outstanding) < min ? BigInt(a.outstanding) : min), BigInt(list[0].outstanding));
    for (const a of list) {
      a.outstanding = String(BigInt(a.outstanding) - m);
      this.s.cleared[lc(a.creditor)] = String(BigInt(this.s.cleared[lc(a.creditor)] ?? "0") + m);
    }
    const cycleId = this.s.cycles.length + 1;
    this.s.cycles.push({ id: cycleId, ids: [...ids], at: this.now() });
    this.save();
    return { cycleId };
  }

  // ---------------------------------------------------------------- group buy

  async openPool(me: Address, tiers: Tier[], deadline: number, creditDays: number, step?: Step) {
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
      invoiceOf: {},
    });
    this.save();
    return id;
  }

  async join(me: Address, poolId: number, qty: bigint, step?: Step) {
    const p = this.openPoolOrThrow(poolId);
    if (lc(me) === lc(p.supplier)) throw new Refused("SupplierCannotJoin", String(poolId));
    const st = p.memberState[lc(me)] ?? MemberState.None;
    if (st === MemberState.Active) throw new Refused("AlreadyMember");
    await this.encrypting(step);
    await this.tx(step);
    if (st === MemberState.None) p.members.push(lc(me) as Address);
    p.memberState[lc(me)] = MemberState.Active;
    p.activeMembers += 1;
    p.orders[lc(me)] = String(qty < MAX_ORDER ? qty : MAX_ORDER);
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
    const due = p.deadline + p.creditDays * DAY;
    let i = p.nextToInvoice;
    const end = Math.min(i + count, p.members.length);
    for (; i < end; i++) {
      const m = p.members[i];
      if (p.memberState[lc(m)] !== MemberState.Active) continue;
      const amount = BigInt(p.orders[lc(m)]) * price;
      const id = Math.max(0, ...this.s.invoices.map((x) => x.id)) + 1;
      this.s.invoices.push({
        id,
        creditor: lc(p.supplier) as Address,
        debtor: lc(m) as Address,
        dueDate: due,
        status: InvoiceStatus.Active,
        poolId,
        viewers: [],
        original: String(amount),
        outstanding: String(amount),
      });
      p.invoiceOf[lc(m)] = id;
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
