import { BASE } from "./env";

/**
 * The one trade the landing page tells: three shops buy Ada's rice together, then what Chidi owes for it
 * goes round in a circle and part of it cancels out. Every figure of it comes from here, so that they agree.
 */
const DOLLAR = 1_000_000n * (BASE === "NGN" ? 1_400n : 1n); // in base units; the demo counts in naira, about 1,400 to the dollar

/** Bola and Ngozi order the same, so that the drawing does not tell who ordered more. */
export const ORDERS = { Chidi: 2_000n, Bola: 600n, Ngozi: 600n };
export type Shop = keyof typeof ORDERS;
export const SHOPS = Object.keys(ORDERS) as Shop[];

/** Ada's prices, the best one last. */
export const TIERS = [
  { from: 1_000n, price: 42n * DOLLAR },
  { from: 3_000n, price: 40n * DOLLAR },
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
  { from: "Ada", to: "Musa", owed: 60_000n * DOLLAR },
  { from: "Musa", to: "Chidi", owed: 50_000n * DOLLAR },
];
/** The smallest debt: what clearing takes off each one. */
export const LEAST = DEBTS.reduce((m, d) => (d.owed < m ? d.owed : m), rice);
