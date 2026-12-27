import type { Address } from "viem";
import type { Amounts, Reading, Snapshot, Tier } from "../types";

/** Reports each step of a long action ("Encrypting in your browser", "Waiting for the chain"). */
export type Step = (label: string) => void;

/** `clears`: may loops go through it? `fresh`: use a wallet that nobody has seen. */
export type Terms = { clears: boolean; fresh: boolean };

/**
 * One interface, two engines:
 * - SimEngine runs the contract rules in the browser (Demo mode, before deploy).
 * - LiveEngine calls Netting.sol / GroupBuy.sol on BSC testnet and uses the Zama SDK.
 * The pages only talk to this interface.
 */
export interface Engine {
  kind: "sim" | "live";
  snapshot(me?: Address | null): Promise<Snapshot>;

  // decryption: each throws if the caller may not decrypt
  revealInvoices(me: Address, ids: number[], step?: Step): Promise<Record<number, Amounts>>;
  /** What each of these loops took off its invoices. */
  revealTaken(me: Address, cycles: number[], step?: Step): Promise<Record<number, bigint>>;
  revealBalance(me: Address, step?: Step): Promise<Reading>;
  revealOrder(me: Address, poolId: number, member: Address, step?: Step): Promise<bigint>;

  // account
  openAccount(me: Address, step?: Step): Promise<void>;
  /** Test money, straight into the account. */
  faucet(me: Address, amount: bigint, step?: Step): Promise<void>;
  /** From the firm's own wallet into its account, and back. */
  deposit(me: Address, amount: bigint, step?: Step): Promise<void>;
  withdraw(me: Address, amount: bigint, step?: Step): Promise<void>;

  // invoices
  issue(me: Address, debtor: Address, amount: bigint, dueDate: number, terms: Terms, step?: Step): Promise<{ id: number; handle: string } | undefined>;
  accept(me: Address, id: number, clears: boolean, step?: Step): Promise<void>;
  reject(me: Address, id: number, step?: Step): Promise<void>;
  close(me: Address, id: number, step?: Step): Promise<void>;
  share(me: Address, id: number, viewer: Address, step?: Step): Promise<void>;
  pay(me: Address, id: number, amount: bigint, step?: Step): Promise<void>;

  // clearing
  setClearing(me: Address, ids: number[], on: boolean, step?: Step): Promise<void>;
  /** Has the clearing bot look for loops now. Returns how many it cleared. */
  checkLoops(step?: Step): Promise<number>;

  // group buy
  openPool(me: Address, tiers: Tier[], deadline: number, creditDays: number, clears: boolean, step?: Step): Promise<number | undefined>;
  join(me: Address, poolId: number, qty: bigint, terms: Terms, step?: Step): Promise<void>;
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
