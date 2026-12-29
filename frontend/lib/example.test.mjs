// The landing page tells one trade in two drawings and a table. The film and the pitch quote its figures. Run: pnpm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEBTS, LEAST, ORDERS, priceFor, SAVED } from "./example.ts";

const M = 1_000_000n * 1_000_000n; // 1m in base units
const { Chidi, ...others } = ORDERS;

test("Chidi gets the better price only when both other shops join", () => {
  // the page says "press the other two shops": if one were enough, the second press would do nothing
  const alone = priceFor(["Chidi"]);
  for (const shop of Object.keys(others)) assert.equal(priceFor(["Chidi", shop]), alone);
  assert.ok(priceFor(Object.keys(ORDERS)) < alone);
  assert.equal(SAVED, M / 5n); // 200,000
});

test("the drawing does not tell which of the encrypted orders is larger", () => {
  // each order is as long in the bar as it is large, and the card says that no shop sees another's order
  assert.equal(new Set(Object.values(others)).size, 1);
});

test("the rice from the group buy is the debt that starts the circle", () => {
  assert.equal(Chidi * priceFor(Object.keys(ORDERS)), DEBTS[0].owed);
  assert.deepEqual(DEBTS.map((d) => d.to), [...DEBTS.slice(1), DEBTS[0]].map((d) => d.from));
});

test("clearing takes 7.5m of debt away, and one of the debts is gone", () => {
  assert.equal(LEAST * BigInt(DEBTS.length), (15n * M) / 2n);
  assert.deepEqual(DEBTS.filter((d) => d.owed === LEAST).length, 1);
});
