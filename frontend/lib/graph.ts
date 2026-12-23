import type { Invoice } from "./types";
import { InvoiceStatus } from "./types";

/**
 * Loop finder, shared by the browser and the server route.
 * Node = firm, edge debtor -> creditor = one Active invoice. With `trust`, an edge needs its two
 * firms to accept each other, and a loop needs every firm in it to accept every other (CLR-3).
 * Without `trust`, every loop is returned.
 * A loop in `cleared` is never returned: clearing took its smallest balance to 0, and balances only
 * go down, so clearing the same invoices again always moves nothing.
 * Finds simple cycles up to `maxLen` (the contract allows 2..16), then picks them greedily:
 * shortest first, each invoice at most once. Amounts are unknown, so short loops are the best guess.
 */
export type Loop = { ids: number[]; firms: string[] };
export type Trust = Record<string, string[]>;

const lc = (a: string) => a.toLowerCase();
const trusts = (t: Trust, a: string, b: string) => a === b || Boolean(t[a]?.includes(b));

/** For each firm in `firms`, the other firms in it that it has not accepted yet. Empty when the loop can clear. */
export function missingTrust(firms: string[], t: Trust): Record<string, string[]> {
  const fs = [...new Set(firms.map(lc))];
  const out: Record<string, string[]> = {};
  for (const a of fs) {
    const miss = fs.filter((b) => !trusts(t, a, b));
    if (miss.length) out[a] = miss;
  }
  return out;
}

/** Edges that could be in a clearable loop: Active, and both firms accept each other. */
export function eligibleEdges(invoices: Invoice[], t?: Trust) {
  return invoices.filter(
    (i) => i.status === InvoiceStatus.Active && (!t || (trusts(t, lc(i.creditor), lc(i.debtor)) && trusts(t, lc(i.debtor), lc(i.creditor)))),
  );
}

/**
 * Firms the caller chose to deal with: the other side of a direct Active invoice or of one it
 * billed, and the supplier of a pool it joined. Not the sender of a Proposed invoice to the
 * caller, nor a member of the caller's own pool: anyone can do either, and that must not earn a
 * stranger the caller's trust.
 */
export function partnersOf(me: string, invoices: Invoice[]) {
  const m = lc(me);
  const s = new Set<string>();
  for (const i of invoices) {
    const mine = lc(i.creditor) === m;
    if (i.status === InvoiceStatus.Active || (i.status === InvoiceStatus.Proposed && mine)) {
      if (mine && i.poolId === 0) s.add(lc(i.debtor));
      if (lc(i.debtor) === m) s.add(lc(i.creditor));
    }
  }
  return [...s];
}

export function trustFrom(pairs: (readonly [string, string])[], flags: readonly unknown[]): Trust {
  const t: Trust = {};
  pairs.forEach(([a, b], i) => flags[i] && (t[a] ??= []).push(b));
  return t;
}

export function findLoops(invoices: Invoice[], cleared: { ids: number[] }[], t?: Trust, maxLen = 16, cap = 200): Loop[] {
  const edges = eligibleEdges(invoices, t);
  const nodes = [...new Set(edges.flatMap((e) => [e.debtor.toLowerCase(), e.creditor.toLowerCase()]))].sort();
  const rank = new Map(nodes.map((n, i) => [n, i]));
  const found: Loop[] = [];
  const keyOf = (ids: number[]) => [...ids].sort((a, b) => a - b).join(",");
  const seen = new Set(cleared.map((c) => keyOf(c.ids)));

  // Bounded DFS from each start node; only visit nodes ranked >= start, so each cycle is found from its smallest node.
  for (const start of nodes) {
    const r0 = rank.get(start)!;
    const stack: { node: string; ids: number[]; firms: string[] }[] = [{ node: start, ids: [], firms: [start] }];
    while (stack.length && found.length < cap) {
      const cur = stack.pop()!;
      for (const e of edges) {
        if (e.debtor.toLowerCase() !== cur.node) continue;
        const next = e.creditor.toLowerCase();
        if (cur.ids.includes(e.id)) continue;
        if (next === start) {
          const ids = [...cur.ids, e.id];
          const key = keyOf(ids);
          if (ids.length >= 2 && !seen.has(key)) {
            seen.add(key);
            found.push({ ids, firms: cur.firms });
          }
          continue;
        }
        if ((rank.get(next) ?? -1) < r0) continue;
        if (cur.firms.includes(next)) continue; // simple cycles only
        if (cur.ids.length + 1 >= maxLen) continue;
        // with trust, every firm must accept every other: prune here so `cap` counts only clearable loops
        if (t && cur.firms.some((f) => !trusts(t, f, next) || !trusts(t, next, f))) continue;
        stack.push({ node: next, ids: [...cur.ids, e.id], firms: [...cur.firms, next] });
      }
    }
  }
  found.sort((a, b) => a.ids.length - b.ids.length || a.ids[0] - b.ids[0]);
  return found;
}

/** Greedy pick for one round: shortest first, each invoice used once. */
export function pickRound(loops: Loop[]): Loop[] {
  const used = new Set<number>();
  const picked: Loop[] = [];
  for (const l of loops) {
    if (l.ids.some((id) => used.has(id))) continue;
    l.ids.forEach((id) => used.add(id));
    picked.push(l);
  }
  return picked;
}
