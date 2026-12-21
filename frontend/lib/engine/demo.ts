import type { Address } from "viem";
import type { Firm, PoolMeta } from "../types";

/** The five demo firms from the PRD story. Test addresses: they exist only in Demo mode. */
export const DEMO_FIRMS: (Firm & { tone: string; initials: string; blurb: string })[] = [
  { address: "0xada0000000000000000000000000000000000001", name: "Ada Rice Imports", trade: "Rice importer", tone: "#E0A33B", initials: "AD", blurb: "Imports rice and sells by the bag. Opens group buys." },
  { address: "0xc41d000000000000000000000000000000000002", name: "Chidi Provisions", trade: "Shop, Balogun market", tone: "#D2452E", initials: "CH", blurb: "Runs a provisions shop. Buys from Ada, sells food to Musa's drivers." },
  { address: "0x3a5a000000000000000000000000000000000003", name: "Musa Haulage", trade: "Trucking", tone: "#7FA7D9", initials: "MU", blurb: "Trucks goods across Lagos. Delivers Ada's rice." },
  { address: "0x6021000000000000000000000000000000000004", name: "Ngozi Mart", trade: "Supermarket, Surulere", tone: "#6FA37A", initials: "NG", blurb: "A small supermarket. Pools rice orders with other shops." },
  { address: "0xba10000000000000000000000000000000000005", name: "Bayo Foods", trade: "Caterer", tone: "#C78CC4", initials: "BA", blurb: "Caters events. Has not turned on clearing yet." },
];

export const DEMO_POOL_META: PoolMeta[] = [
  { poolId: 1, product: "Long-grain parboiled rice", unit: "50 kg bag", note: "Landed at Apapa. Delivery by Musa Haulage." },
  { poolId: 2, product: "Interstate truck runs", unit: "trip", note: "Lagos to Ibadan, 20-tonne truck." },
];

export const demoFirm = (a?: string) => DEMO_FIRMS.find((f) => f.address.toLowerCase() === a?.toLowerCase());

export const ADA = DEMO_FIRMS[0].address as Address;
export const CHIDI = DEMO_FIRMS[1].address as Address;
export const MUSA = DEMO_FIRMS[2].address as Address;
export const NGOZI = DEMO_FIRMS[3].address as Address;
export const BAYO = DEMO_FIRMS[4].address as Address;
