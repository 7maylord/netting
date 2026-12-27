/**
 * Loop finder, shared by the clearing bot and Demo mode.
 * Node = firm, edge debtor -> creditor = one accepted invoice that both sides let loops go through.
 * The bot sees firms as code numbers only: it can tell that 71 owes 35, not who they are.
 * A loop in `cleared` is never returned: clearing took its smallest balance to 0, and balances only
 * go down, so clearing the same invoices again always moves nothing.
 * Finds simple cycles up to `maxLen` (the contract allows 2..16), then picks them greedily:
 * shortest first, each invoice at most once. Amounts are unknown, so short loops are the best guess.
 */
export type Edge = { id: number; debtor: string; creditor: string };
export type Loop = { ids: number[]; firms: string[] };

export function findLoops(edges: Edge[], cleared: { ids: number[] }[], maxLen = 16, cap = 200): Loop[] {
  const nodes = [...new Set(edges.flatMap((e) => [e.debtor, e.creditor]))].sort();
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
        if (e.debtor !== cur.node || cur.ids.includes(e.id)) continue;
        const next = e.creditor;
        if (next === start) {
          const ids = [...cur.ids, e.id];
          const key = keyOf(ids);
          if (ids.length >= 2 && !seen.has(key)) {
            seen.add(key);
            found.push({ ids, firms: cur.firms });
          }
          continue;
        }
        if (rank.get(next)! < r0) continue;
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
