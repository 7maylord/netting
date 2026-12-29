import { BASE } from "./env";

/**
 * The one trade the landing page tells: three shops buy Ada's rice together, then what Chidi owes for it
 * goes round in a circle and part of it cancels out. Every figure of it comes from here, so that they agree.
 */
const ONE = 1_000_000n; // one token in base units
const LOT = BASE === "NGN" ? 1n : 250n; // the same trade in the demo's naira: 400 bags at 10,000, not 100,000 at 40

/** Bola and Ngozi order the same, so that the drawing does not tell who ordered more. */
export const ORDERS = { Chidi: 400n * LOT, Bola: 120n * LOT, Ngozi: 120n * LOT };
export type Shop = keyof typeof ORDERS;
export const SHOPS = Object.keys(ORDERS) as Shop[];

/** Ada's prices, the best one last. */
export const TIERS = [
  { from: 200n * LOT, price: (10_500n * ONE) / LOT },
  { from: 600n * LOT, price: (10_000n * ONE) / LOT },
];
/** What a bag costs each of these shops when they order together. */
export function priceFor(shops: string[]) {
  const bags = shops.reduce((t, s) => t + ORDERS[s as Shop], 0n);
  return TIERS.findLast((t) => bags >= t.from)!.price;
}

const rice = ORDERS.Chidi * priceFor(SHOPS);
export const SAVED = ORDERS.Chidi * priceFor(["Chidi"]) - rice;

export type Firm = "Chidi" | "Ada" | "Musa";
export const DEBTS: { from: Firm; to: Firm; owed: bigint }[] = [
  { from: "Chidi", to: "Ada", owed: rice },
  { from: "Ada", to: "Musa", owed: 3_000_000n * ONE },
  { from: "Musa", to: "Chidi", owed: 2_500_000n * ONE },
];
/** The smallest debt: what clearing takes off each one. */
export const LEAST = DEBTS.reduce((m, d) => (d.owed < m ? d.owed : m), rice);
