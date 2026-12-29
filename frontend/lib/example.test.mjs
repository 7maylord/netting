// The landing page tells one trade in two drawings and a table. The README quotes its figures. Run: pnpm test
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.NEXT_PUBLIC_TOKEN_SYMBOL = "cUSDC"; // dollars, as on the live site
const { DEBTS, LEAST, ORDERS, priceFor, SAVED } = await import("./example.ts");

const K = 1_000n * 1_000_000n; // 1,000 dollars in base units
const { Chidi, ...others } = ORDERS;

test("Chidi gets the better price only when both other shops join", () => {
  // the page says "press the other two shops": if one were enough, the second press would do nothing
  const alone = priceFor(["Chidi"]);
  for (const shop of Object.keys(others)) assert.equal(priceFor(["Chidi", shop]), alone);
  assert.ok(priceFor(Object.keys(ORDERS)) < alone);
  assert.equal(SAVED, 4n * K);
});

test("the drawing does not tell which of the encrypted orders is larger", () => {
  // each order is as long in the bar as it is large, and the card says that no shop sees another's order
  assert.equal(new Set(Object.values(others)).size, 1);
});

test("the rice from the group buy is the debt that starts the circle", () => {
  assert.equal(Chidi * priceFor(Object.keys(ORDERS)), DEBTS[0].owed);
  assert.deepEqual(DEBTS.map((d) => d.to), [...DEBTS.slice(1), DEBTS[0]].map((d) => d.from));
});

test("every debt fits a small firm: 10,000 to 200,000 dollars, before and after clearing", () => {
  const owed = DEBTS.flatMap((d) => [d.owed, d.owed - LEAST]).filter(Boolean);
  for (const v of owed) assert.ok(v >= 10n * K && v <= 200n * K, `${v / K},000 dollars`);
});

test("clearing takes 150,000 dollars of debt away, and one of the debts is gone", () => {
  assert.equal(LEAST * BigInt(DEBTS.length), 150n * K);
  assert.deepEqual(DEBTS.filter((d) => d.owed === LEAST).length, 1);
});
