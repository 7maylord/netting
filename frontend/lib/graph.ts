import type { Invoice } from "./types";
import { InvoiceStatus } from "./types";

/**
 * Loop finder, shared by the browser and the server route.
 * Node = firm, edge debtor -> creditor = one Active invoice whose two firms both consented.
 * Finds simple cycles up to `maxLen` (the contract allows 2..16), then picks them greedily:
 * shortest first, each invoice at most once. Amounts are unknown, so short loops are the best guess.
 */
export type Loop = { ids: number[]; firms: string[] };

export function eligibleEdges(invoices: Invoice[], consent: Record<string, boolean>) {
  return invoices.filter(
    (i) =>
      i.status === InvoiceStatus.Active &&
      consent[i.creditor.toLowerCase()] &&
      consent[i.debtor.toLowerCase()],
  );
}

export function findLoops(invoices: Invoice[], consent: Record<string, boolean>, maxLen = 16, cap = 200): Loop[] {
  const edges = eligibleEdges(invoices, consent);
  const nodes = [...new Set(edges.flatMap((e) => [e.debtor.toLowerCase(), e.creditor.toLowerCase()]))].sort();
  const rank = new Map(nodes.map((n, i) => [n, i]));
  const found: Loop[] = [];
  const seen = new Set<string>();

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
          const key = [...ids].sort((a, b) => a - b).join(",");
          if (ids.length >= 2 && !seen.has(key)) {
            seen.add(key);
            found.push({ ids, firms: cur.firms });
          }
          continue;
        }
        if ((rank.get(next) ?? -1) < r0) continue;
        if (cur.firms.includes(next)) continue; // simple cycles only
        if (cur.ids.length + 1 >= maxLen) continue;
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
