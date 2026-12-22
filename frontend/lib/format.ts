import { TOKEN_SYMBOL } from "./env";
import { BASE, convert, curSign, shownCur } from "./fx";

export const DECIMALS = 6n;
const ONE = 10n ** DECIMALS;

/** "4,000,000.5" -> base units (6 decimals). */
export function toUnits(s: string): bigint {
  const clean = s.replace(/[,\s₦]/g, "");
  if (!/^\d*(\.\d*)?$/.test(clean) || clean === "" || clean === ".") throw new Error("Enter a number.");
  const [w, f = ""] = clean.split(".");
  return BigInt(w || "0") * ONE + BigInt((f + "000000").slice(0, 6));
}

export function fromUnits(v: bigint): number {
  return Number(v / ONE) + Number(v % ONE) / 1e6;
}

/**
 * A token amount in the shown currency: $4,000 / ₦4,000,000, or $4k / ₦4.2m when short.
 * "≈" marks a value converted at the live rate (see lib/fx.ts).
 */
export function money(v: bigint, short = false): string {
  const c = shownCur();
  const n = convert(fromUnits(v));
  const p = (c === BASE ? "" : "≈") + curSign(c);
  if (short) {
    if (n >= 1e9) return `${p}${trim(n / 1e9)}bn`;
    if (n >= 1e6) return `${p}${trim(n / 1e6)}m`;
    if (n >= 1e3) return `${p}${trim(n / 1e3)}k`;
  }
  return `${p}${n.toLocaleString(c === "NGN" ? "en-NG" : "en-US", { maximumFractionDigits: 2 })}`;
}

const trim = (n: number) => (Math.round(n * 100) / 100).toString();

export const sym = TOKEN_SYMBOL;

export const short = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");

export function dateOf(unix: number) {
  return new Date(unix * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function relDays(unix: number, now: number) {
  const d = Math.round((unix - now) / 86400);
  if (d === 0) return "today";
  if (d > 0) return `in ${d} day${d === 1 ? "" : "s"}`;
  return `${-d} day${d === -1 ? "" : "s"} ago`;
}

export const lc = (a: string) => a.toLowerCase();
export const same = (a?: string, b?: string) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());
