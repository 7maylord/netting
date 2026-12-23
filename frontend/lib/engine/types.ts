import type { Address } from "viem";
import type { Amounts, Reading, Snapshot, Tier } from "../types";

/** Reports each step of a long action ("Encrypting in your browser", "Waiting for the chain"). */
export type Step = (label: string) => void;

export type ClearResult = { cycleId: number; txHash?: string };

/**
 * One interface, two engines:
 * - SimEngine runs the contract rules in the browser (Demo mode, before deploy).
 * - LiveEngine calls Netting.sol / GroupBuy.sol on BSC testnet and uses the Zama SDK.
 * The pages only talk to this interface.
 */
export interface Engine {
  kind: "sim" | "live";
  /** With `me`, `trust[me]` is exact (not capped): the switch shows and revokes all of it. */
  snapshot(me?: Address | null): Promise<Snapshot>;

  // decryption: each throws if the caller may not decrypt
  revealInvoices(me: Address, ids: number[], step?: Step): Promise<Record<number, Amounts>>;
  revealCleared(me: Address, step?: Step): Promise<Reading>;
  revealBalance(me: Address, step?: Step): Promise<Reading>;
  revealOrder(me: Address, poolId: number, member: Address, step?: Step): Promise<bigint>;

  // firm
  setPeers(me: Address, peers: string[], on: boolean, step?: Step): Promise<void>;
  faucet(me: Address, amount: bigint, step?: Step): Promise<void>;

  // invoices
  issue(me: Address, debtor: Address, amount: bigint, dueDate: number, step?: Step): Promise<{ id: number; handle: string } | undefined>;
  accept(me: Address, id: number, step?: Step): Promise<void>;
  reject(me: Address, id: number, step?: Step): Promise<void>;
  close(me: Address, id: number, step?: Step): Promise<void>;
  share(me: Address, id: number, viewer: Address, step?: Step): Promise<void>;
  pay(me: Address, id: number, amount: bigint, step?: Step): Promise<void>;

  // clearing
  clear(me: Address, ids: number[], step?: Step): Promise<ClearResult>;

  // group buy
  openPool(me: Address, tiers: Tier[], deadline: number, creditDays: number, step?: Step): Promise<number | undefined>;
  join(me: Address, poolId: number, qty: bigint, step?: Step): Promise<void>;
  changeOrder(me: Address, poolId: number, qty: bigint, step?: Step): Promise<void>;
  cancelOrder(me: Address, poolId: number, step?: Step): Promise<void>;
  closePool(me: Address, poolId: number, step?: Step): Promise<void>;
  finalizePool(me: Address, poolId: number, step?: Step): Promise<number>;
  invoiceBatch(me: Address, poolId: number, count: number, step?: Step): Promise<void>;

  /** Demo only: move the simulated clock forward. */
  advance?(seconds: number): Promise<void>;
  /** Demo only: put the demo data back to its start. */
  reset?(): Promise<void>;
}
