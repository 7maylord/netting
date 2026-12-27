import type { Address, Hex } from "viem";
import { partnership, USES, type Keys, type Use } from "./keys";
import type { ChainAccount } from "./reads";

type Party = { wallet: Address };
type OnChain = { poolId: number; creditor: Party; debtor: Party; viewers: readonly Address[] };
/** Whose wallet it is. `with`: it is only used with that firm. `slot`: the same on both wallets of a pair. `key`: it is mine. */
type Entry = { firm: Address; with?: Address; slot?: string; key?: Hex };
/** `next`: the first wallet that these two firms have not used, for each use. */
type Partner = { pair: ReturnType<typeof partnership>; next: Record<Use, number> };

/** An invoice as one firm sees it: firms where it can tell, else the wallets on the chain. */
export type Seen = { creditor: Address; debtor: Address; viewers: Address[]; mine?: "creditor" | "debtor"; sharedBy?: Address; key?: Hex };

const lc = (a: string) => a.toLowerCase();

/** What one firm can recognise on the chain: the public app wallets, and the wallets it shares with each partner. */
export class Book {
  private known = new Map<string, Entry>();
  private partners = new Map<string, Partner>();
  private pairs = new Map<Hex, Partner["pair"]>(); // slow to make, so kept between reads
  private keys: Keys | null;

  constructor(keys: Keys | null) {
    this.keys = keys;
  }

  read(accounts: ChainAccount[], invoices: OnChain[], members: readonly Address[]) {
    const used: Record<Use, Set<string>> = {
      invoice: new Set(invoices.filter((i) => !i.poolId).flatMap((i) => [lc(i.creditor.wallet), lc(i.debtor.wallet)])),
      pool: new Set([...members.map(lc), ...invoices.filter((i) => i.poolId).map((i) => lc(i.debtor.wallet))]),
      view: new Set(invoices.flatMap((i) => i.viewers.map(lc))),
    };
    this.known.clear();
    this.partners.clear();
    const me = accounts.find((a) => a.key === this.keys?.publicKey)?.owner;
    for (const a of accounts) {
      const isMe = a.owner === me;
      this.known.set(lc(a.wallet), { firm: a.owner, key: isMe ? this.keys!.privateKey : undefined });
      if (!me || isMe) continue;
      const pair = this.pairs.get(a.key) ?? partnership(this.keys!, a.key);
      this.pairs.set(a.key, pair);
      const next = { invoice: 0, pool: 0, view: 0 };
      this.partners.set(lc(a.owner), { pair, next });
      for (const use of USES) {
        for (; ; next[use]++) {
          const { key, mine, theirs } = pair(use, next[use]);
          const both = [mine, theirs].map(lc);
          if (!both.some((w) => used[use].has(w))) break;
          const slot = `${use} ${next[use]}`;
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

  invoice(inv: OnChain): Seen {
    const [c, d] = [inv.creditor, inv.debtor].map((s) => this.known.get(lc(s.wallet)));
    // The two halves of one partnership, or it is not mine: anyone can put any wallet on an invoice.
    const ours = c && d && d.with === c.firm && (inv.poolId ? !c.with : c.with === d.firm && c.slot === d.slot);
    const name = (s: Party, e?: Entry) => (e && (ours || !e.with) ? e.firm : s.wallet);
    const viewer = inv.viewers.map((v) => this.known.get(lc(v))).find((e) => e?.key);
    return {
      creditor: name(inv.creditor, c),
      debtor: name(inv.debtor, d),
      viewers: inv.viewers.map((v) => this.firm(v)),
      mine: ours ? (c.key ? "creditor" : "debtor") : undefined,
      sharedBy: ours ? undefined : viewer?.with,
      key: ours ? (c.key ?? d.key) : viewer?.key,
    };
  }

  /** The wallets to use with a partner next, the last ones for this use or new ones: the key of mine, the address of theirs. */
  pick(partner: Address, use: Use, fresh = false) {
    const p = this.partners.get(lc(partner));
    if (!p) throw new Error("That firm has no Netting account yet. It opens one under Your firm.");
    const n = fresh ? p.next[use] : Math.max(0, p.next[use] - 1);
    return { n, ...p.pair(use, n) };
  }
}
