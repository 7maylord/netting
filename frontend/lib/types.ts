import type { Address } from "viem";

export const InvoiceStatus = { None: 0, Proposed: 1, Active: 2, Closed: 3, Rejected: 4 } as const;
export type InvoiceStatus = (typeof InvoiceStatus)[keyof typeof InvoiceStatus];
export const STATUS_NAME = ["None", "Proposed", "Active", "Closed", "Rejected"] as const;

export const PoolState = { None: 0, Open: 1, Closing: 2, Succeeded: 3, Failed: 4 } as const;
export type PoolState = (typeof PoolState)[keyof typeof PoolState];
export const POOL_STATE_NAME = ["None", "Open", "Closing", "Succeeded", "Failed"] as const;

export const MemberState = { None: 0, Active: 1, Cancelled: 2 } as const;
export type MemberState = (typeof MemberState)[keyof typeof MemberState];

/** An invoice as the signed-in firm sees it. Amounts are never here: they stay encrypted. */
export type Invoice = {
  id: number;
  creditor: Address; // the firm, if this firm can tell which one it is. Else the wallet on the chain.
  debtor: Address;
  wallets: { creditor: Address; debtor: Address }; // what everyone else sees
  dueDate: number; // unix seconds
  status: InvoiceStatus;
  poolId: number;
  viewers: Address[];
  clears: { creditor: boolean; debtor: boolean }; // does this side let loops go through it?
  mine?: "creditor" | "debtor";
  sharedBy?: Address; // I am a viewer, and this firm let me in
  handle?: string; // the ciphertext of what is left. It changes with every payment and clearing.
};

/** A decrypted value and the ciphertext it came from. Once the chain holds another one, the value is out of date. */
export type Reading = { value: bigint; handle: string };
export type Amounts = { original: bigint; outstanding: bigint; handle: string };

/** Decrypted invoice amounts without those whose ciphertext has changed since. */
export function stillCurrent(read: Record<number, Amounts>, invoices: Pick<Invoice, "id" | "handle">[]): Record<number, Amounts> {
  const now = new Map(invoices.map((i) => [i.id, i.handle]));
  return Object.fromEntries(Object.entries(read).filter(([id, a]) => (now.get(Number(id)) ?? a.handle) === a.handle));
}

/**
 * Reads can overtake each other on the way, and the firm can be switched meanwhile. `ask` says for whom to read, which
 * is always the firm of now and never the one that began the action, and gives a check for when the answer is there: may
 * it be shown? Not if another firm is looking by then, or the same one with other keys (they have their own engine),
 * and not after the answer to a later question.
 */
export function inOrder<E>() {
  type View = { engine: E; me: Address | null };
  let now: View | null = null;
  let asked = 0;
  let shown = 0;
  return {
    /** Who is looking from now on. Null while there is no engine for them yet. */
    from: (view: View | null) => void (now = view),
    /** Is this firm still looking? If not, nothing that was decrypted for it may be kept. */
    isNow: (me: Address | null) => now?.me === me,
    ask() {
      const view = now;
      if (!view) return null;
      const n = ++asked;
      const current = () => {
        if (view !== now || n < shown) return false;
        shown = n;
        return true;
      };
      return { ...view, current };
    },
  };
}

export type Tier = { minQty: bigint; unitPrice: bigint };

export type Pool = {
  id: number;
  supplier: Address;
  deadline: number;
  creditDays: number;
  tierReached: number; // 0 = none / failed
  state: PoolState;
  activeMembers: number;
  nextToInvoice: number;
  tiers: Tier[];
  members: Address[]; // firms where I can tell, else wallets
  memberState: Record<string, MemberState>; // lowercased address
  invoiceOf: Record<string, number>; // member -> invoice id, after invoiceBatch
};

export type Cycle = { id: number; ids: number[]; txHash?: string; at?: number };

export type Snapshot = {
  invoices: Invoice[];
  pools: Pool[];
  cycles: Cycle[];
  accounts: Address[]; // every firm with an account, in the order they opened it
  now: number; // unix seconds (sim clock or chain time)
  balance?: string; // the ciphertext of my balance
};

/** Accounts share a group of 16. A payment rewrites every balance in it, so it hides among them. */
export const GROUP = 16;
export const groupOf = (accounts: Address[], firm: Address) => Math.floor(accounts.findIndex((a) => a.toLowerCase() === firm.toLowerCase()) / GROUP);

export type Firm = { address: Address; name: string; trade?: string };

export type PoolMeta = { poolId: number; supplier?: string; product: string; unit: string; note?: string };

/** True while the chain holds a firm or a pool that has no name here, such as one that is newer than the page. */
export const unnamed = (s: Pick<Snapshot, "accounts" | "pools">, firms: Record<string, Firm>, meta: Record<number, PoolMeta>) =>
  s.accounts.some((a) => !firms[a.toLowerCase()]) || s.pools.some((p) => !meta[p.id]);

export const EMPTY: Snapshot = { invoices: [], pools: [], cycles: [], accounts: [], now: 0 };
