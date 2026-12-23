import type { Address } from "viem";

export const InvoiceStatus = { None: 0, Proposed: 1, Active: 2, Closed: 3, Rejected: 4 } as const;
export type InvoiceStatus = (typeof InvoiceStatus)[keyof typeof InvoiceStatus];
export const STATUS_NAME = ["None", "Proposed", "Active", "Closed", "Rejected"] as const;

export const PoolState = { None: 0, Open: 1, Closing: 2, Succeeded: 3, Failed: 4 } as const;
export type PoolState = (typeof PoolState)[keyof typeof PoolState];
export const POOL_STATE_NAME = ["None", "Open", "Closing", "Succeeded", "Failed"] as const;

export const MemberState = { None: 0, Active: 1, Cancelled: 2 } as const;
export type MemberState = (typeof MemberState)[keyof typeof MemberState];

/** Public part of an invoice. Amounts are never here: they stay encrypted. */
export type Invoice = {
  id: number;
  creditor: Address;
  debtor: Address;
  dueDate: number; // unix seconds
  status: InvoiceStatus;
  poolId: number;
  viewers: Address[];
};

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
  members: Address[];
  memberState: Record<string, MemberState>; // lowercased address
  invoiceOf: Record<string, number>; // member -> invoice id, after invoiceBatch
};

export type Cycle = { id: number; ids: number[]; txHash?: string; at?: number };

export type Snapshot = {
  invoices: Invoice[];
  pools: Pool[];
  trust: Record<string, string[]>; // lowercased firm -> lowercased peers it accepts in a loop
  peersStale?: boolean; // the event index could not catch up: loops may be missing, already cleared, or revert
  cycles: Cycle[];
  now: number; // unix seconds (sim clock or chain time)
};

export type Firm = { address: Address; name: string; trade?: string };

export type PoolMeta = { poolId: number; product: string; unit: string; note?: string };

export const EMPTY: Snapshot = { invoices: [], pools: [], trust: {}, cycles: [], now: 0 };
