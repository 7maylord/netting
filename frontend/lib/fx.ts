import { useSyncExternalStore } from "react";
import { TOKEN_SYMBOL } from "./env";

/**
 * Which currency amounts are shown in. Amounts on chain are in the pay token: USDC live
 * (cUSDCMock), naira in the demo (cNGN). With a live USDC/NGN rate, any amount can be shown in
 * the other currency. Inputs stay in the token, because that is what goes on chain.
 */
export type Cur = "USD" | "NGN";
// ponytail: the token's currency is read from its symbol (cUSDC -> USD, else NGN); add an env var for a third token
export const BASE: Cur = /usd/i.test(TOKEN_SYMBOL) ? "USD" : "NGN";
const KEY = "netting.currency";

export type Fx = { shown: Cur; ngnPerUsd: number | null; at: number | null };
const START: Fx = { shown: BASE, ngnPerUsd: null, at: null };
let state = START;
const subs = new Set<() => void>();
const set = (patch: Partial<Fx>) => {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));

export const useFx = () => useSyncExternalStore(subscribe, () => state, () => START);

/** The currency amounts are shown in right now: the token's own unless a rate is loaded. */
export const shownCur = (): Cur => (state.ngnPerUsd ? state.shown : BASE);
export const curSign = (c: Cur = shownCur()) => (c === "NGN" ? "₦" : "$");

/** A token amount (whole units) in the shown currency. */
export function convert(n: number): number {
  const c = shownCur();
  if (c === BASE || !state.ngnPerUsd) return n;
  return BASE === "USD" ? n * state.ngnPerUsd : n / state.ngnPerUsd;
}

export function toggleCurrency() {
  if (!state.ngnPerUsd) return; // no rate: stay in the token's currency
  const shown: Cur = state.shown === "USD" ? "NGN" : "USD";
  window.localStorage.setItem(KEY, shown);
  set({ shown });
}

let loading: Promise<void> | null = null;
/** Fetches the rate once per page load; on failure, amounts stay in the token's currency and a later call retries. */
export function loadRate() {
  loading ??= (async () => {
    try {
      const r = await fetch("/api/fx");
      if (!r.ok) throw new Error();
      const j = (await r.json()) as { ngnPerUsd: number; at: number | null };
      const saved = window.localStorage.getItem(KEY);
      set({ ngnPerUsd: j.ngnPerUsd, at: j.at, shown: saved === "USD" || saved === "NGN" ? saved : state.shown });
    } catch {
      loading = null;
    }
  })();
  return loading;
}
