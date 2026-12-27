/**
 * Loop finder, shared by the clearing bot and Demo mode.
 * Node = firm, edge debtor -> creditor = one accepted invoice that both sides let loops go through.
 * The bot sees firms as code numbers only: it can tell that 71 owes 35, not who they are.
 * A loop in `cleared` is never returned: clearing took its smallest balance to 0, and balances only
 * go down, so clearing the same invoices again always moves nothing.
 * Finds simple cycles up to `maxLen` (the contract allows 2..16), then picks them greedily:
 * shortest first, each invoice at most once. Amounts are unknown, so short loops are the best guess.
 *
 * Anyone can accept their own invoices, and a few dozen of those can hold millions of loops or dead ends.
 * So the search has limits for each invoice it starts from: such a party runs into them, and the loops of
 * others are still found.
 */
export type Edge = { id: number; debtor: string; creditor: string };
export type Loop = { ids: number[]; firms: string[] };

const STEPS = 1_000; // invoices to look at after this one: every loop of 4 where each firm owes 9 others
const LOOPS = 20; // through this one in one round. The next round finds the next ones.

export function findLoops(edges: Edge[], cleared: { ids: number[] }[], maxLen = 16): Loop[] {
  const owed = new Map<string, Edge[]>(); // by the firm that owes
  for (const e of edges) {
    const list = owed.get(e.debtor);
    if (list) list.push(e);
    else owed.set(e.debtor, [e]);
  }
  const found: Loop[] = [];
  const keyOf = (ids: number[]) => [...ids].sort((a, b) => a - b).join(",");
  const seen = new Set(cleared.map((c) => keyOf(c.ids)));

  // From each invoice, one further at a time, so short loops come first. Only through firms that sort after the
  // one that owes it, so that each loop is found once, from its first firm.
  for (const { id, debtor: start, creditor } of edges) {
    let steps = STEPS;
    let loops = LOOPS;
    let paths: Loop[] = creditor > start ? [{ ids: [id], firms: [start, creditor] }] : [];
    for (let length = 2; length <= maxLen && paths.length; length++) {
      const longer: Loop[] = [];
      for (const { ids, firms } of paths) {
        for (const e of owed.get(firms[length - 1]) ?? []) {
          if (!steps || !loops) break;
          steps--;
          const path = [...ids, e.id];
          if (e.creditor > start && !firms.includes(e.creditor)) longer.push({ ids: path, firms: [...firms, e.creditor] });
          if (e.creditor !== start || seen.has(keyOf(path))) continue;
          seen.add(keyOf(path));
          found.push({ ids: path, firms });
          loops--;
        }
      }
      paths = longer;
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
