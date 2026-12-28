// Run: pnpm test
import assert from "node:assert/strict";
import { test } from "node:test";
const { decoded } = await import("./decoded.ts");

// The animation shows money. It must stop on the exact amount, and must not jump the layout on the way.
test("a decoding amount ends exactly right and never changes length", () => {
  for (const text of ["$4,000,000", "≈₦1,500.25", "Cleared", ""]) {
    for (let step = 0; step <= 12; step++) assert.equal(decoded(text, step, 12).length, text.length);
    assert.equal(decoded(text, 12, 12), text);
    assert.equal(decoded(text, 99, 12), text);
  }
});

test("only the figures change while an amount decodes", () => {
  // figures are all as wide as each other in the text font, letters are not: a letter in between would make the line jump
  const shape = (s) => s.replace(/\d/g, "0");
  for (const text of ["$4,000,000", "≈₦2.5m", "1,000 bags", "Cleared"]) {
    for (let step = 0; step <= 12; step++) assert.equal(shape(decoded(text, step, 12)), shape(text));
  }
});

test("an amount is hidden before it decodes", () => {
  assert.notEqual(decoded("$4,000,000", 0, 12), "$4,000,000");
});
