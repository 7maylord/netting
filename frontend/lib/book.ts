import type { Address, Hex } from "viem";
import { partnership, type Keys } from "./keys";
import type { ChainAccount } from "./reads";

type Party = { wallet: Address };
type OnChain = { id: number; poolId: number; creditor: Party; debtor: Party; viewers: readonly Address[] };
/** Whose wallet it is. `with`: it is only used with that firm. `slot`: the same on both wallets of a pair. `key`: it is mine. */
type Entry = { firm: Address; with?: Address; slot?: string; key?: Hex };
/** Two firms use these wallets one after another. */
const LINES = ["invoice", "pool"] as const;
export type Line = (typeof LINES)[number];
/** `next`: the first wallet that these two firms have not used, in each line. */
type Partner = { firm: Address; pair: ReturnType<typeof partnership>; next: Record<Line, number> };

/** An invoice as one firm sees it: firms where it can tell, else the wallets on the chain. */
export type Seen = { creditor: Address; debtor: Address; viewers: Address[]; mine?: "creditor" | "debtor"; sharedBy?: Address; key?: Hex };

const lc = (a: string) => a.toLowerCase();

/** What one firm can recognise on the chain: the public app wallets, and the wallets it shares with each partner. */
export class Book {
  private known = new Map<string, Entry>();
  private partners = new Map<string, Partner>();
  private pairs = new Map<Hex, Partner["pair"]>(); // slow to make, so kept between reads
  private keys: Keys | null;
  private me?: Address;

  constructor(keys: Keys | null) {
    this.keys = keys;
  }

  read(accounts: ChainAccount[], invoices: OnChain[], members: readonly Address[]) {
    const used: Record<Line, Set<string>> = {
      invoice: new Set(invoices.filter((i) => !i.poolId).flatMap((i) => [lc(i.creditor.wallet), lc(i.debtor.wallet)])),
      pool: new Set([...members.map(lc), ...invoices.filter((i) => i.poolId).map((i) => lc(i.debtor.wallet))]),
    };
    this.known.clear();
    this.partners.clear();
    const me = (this.me = accounts.find((a) => a.key === this.keys?.publicKey)?.owner);
    for (const a of accounts) {
      const isMe = a.owner === me;
      this.known.set(lc(a.wallet), { firm: a.owner, key: isMe ? this.keys!.privateKey : undefined });
      if (!me || isMe) continue;
      const pair = this.pairs.get(a.key) ?? partnership(this.keys!, a.key);
      this.pairs.set(a.key, pair);
      const next = { invoice: 0, pool: 0 };
      this.partners.set(lc(a.owner), { firm: a.owner, pair, next });
      for (const line of LINES) {
        for (; ; next[line]++) {
          const { key, mine, theirs } = pair(line, next[line]);
          const both = [mine, theirs].map(lc);
          if (!both.some((w) => used[line].has(w))) break;
          const slot = `${line} ${next[line]}`;
          this.known.set(both[0], { firm: me, with: a.owner, slot, key });
          this.known.set(both[1], { firm: a.owner, with: me, slot });
        }
      }
    }
    return this;
  }

  /** The firm that uses this wallet, or the wallet itself. */
  firm(wallet: Address): Address {
    return this.known.get(lc(wallet))?.firm ?? wallet;
  }

  /** The private key, if the wallet is mine. */
  keyOf(wallet: Address) {
    return this.known.get(lc(wallet))?.key;
  }

  /**
   * The wallets that a partner and I would read this invoice with. They are made from its number: who may read
   * an invoice is public, so anyone can copy a viewer onto an invoice of their own. There it means nothing.
   */
  // ponytail: one key for each partner and each shared invoice of anyone, about 0.8 ms, kept after that. A hint on the chain would save it once there are thousands.
  private views({ id, viewers }: OnChain) {
    const all = new Map<string, Entry>();
    if (!viewers.length || !this.me) return all;
    for (const { firm, pair } of this.partners.values()) {
      const { key, mine, theirs } = pair("view", id);
      all.set(lc(mine), { firm: this.me, with: firm, key }).set(lc(theirs), { firm, with: this.me });
    }
    return all;
  }

  invoice(inv: OnChain): Seen {
    const [c, d] = [inv.creditor, inv.debtor].map((s) => this.known.get(lc(s.wallet)));
    // The two halves of one partnership, or it is not mine: anyone can put any wallet on an invoice.
    const ours = c && d && d.with === c.firm && (inv.poolId ? !c.with : c.with === d.firm && c.slot === d.slot);
    const name = (s: Party, e?: Entry) => (e && (ours || !e.with) ? e.firm : s.wallet);
    const views = this.views(inv);
    const viewer = inv.viewers.map((v) => views.get(lc(v))).find((e) => e?.key);
    return {
      creditor: name(inv.creditor, c),
      debtor: name(inv.debtor, d),
      viewers: inv.viewers.map((v) => views.get(lc(v))?.firm ?? this.firm(v)),
      mine: ours ? (c.key ? "creditor" : "debtor") : undefined,
      sharedBy: ours ? undefined : viewer?.with,
      key: ours ? (c.key ?? d.key) : viewer?.key,
    };
  }

  private partner(firm: Address) {
    const p = this.partners.get(lc(firm));
    if (!p) throw new Error("That firm has no Netting account yet. It opens one under Your firm.");
    return p;
  }

  /** The wallets to use with a partner next, the last ones of this line or new ones: the key of mine, the address of theirs. */
  pick(partner: Address, line: Line, fresh = false) {
    const { pair, next } = this.partner(partner);
    const n = fresh ? next[line] : Math.max(0, next[line] - 1);
    return { n, ...pair(line, n) };
  }

  /** The wallet that a partner reads this invoice with. */
  viewer(partner: Address, id: number) {
    return this.partner(partner).pair("view", id).theirs;
  }
}
