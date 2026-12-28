// The design rules at the top of app/globals.css, as checks. A difference on screen has to mean something,
// so a space, corner, line or colour that is not one of the shared ones is a mistake.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const css = readFileSync(new URL("app/globals.css", root), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const declarations = [...css.matchAll(/(?<=[;{]\s*)([\w-]+)\s*:\s*([^;{}]+)(?=[;}])/g)].map(([, name, value]) => ({ name, value: value.trim() }));
/** Declarations of these properties whose value breaks the rule. Tokens (--x) may hold raw values: that is what they are for. */
const broken = (names, bad) => declarations.filter((d) => names.test(d.name) && bad.test(d.value.replace(/var\([^)]*\)/g, ""))).map((d) => `${d.name}: ${d.value}`);
const pages = ["app", "components"].flatMap((d) => readdirSync(new URL(d, root), { recursive: true }).filter((f) => f.endsWith(".tsx")).map((f) => [`${d}/${f}`, readFileSync(new URL(`${d}/${f}`, root), "utf8")]));
const LENGTH = /(?<![\w.])-?(?!0(?![\w.]))[\d.]+(px|rem|vw|vh)/; // em is fine: it follows the text

test("no rule is swallowed by a brace too many or too few", () => {
  let depth = 0;
  for (const line of css.split("\n")) {
    if (/^[.\w:*@].*\{$/.test(line)) assert.equal(depth, 0, `this rule starts inside another one: ${line}`);
    depth += (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0);
  }
  assert.equal(depth, 0);
});

test("every space comes from the shared scale", () => {
  assert.deepEqual(broken(/^(margin|padding|(row-|column-)?gap)(-|$)/, LENGTH), []);
});

test("every corner is one of the shared ones", () => {
  assert.deepEqual(broken(/^border(-\w+)*-radius$/, LENGTH), []);
});

test("every colour outside the tokens is a token or a mix of tokens", () => {
  assert.deepEqual(broken(/^(?!--)/, /#[0-9a-f]{3,8}\b|rgba?\(/i), []);
});

test("pages leave space, lines and colours to the stylesheet", () => {
  assert.ok(pages.length > 20);
  const inline = pages.flatMap(([f, text]) =>
    [...text.matchAll(/style=\{\{([^}]*)\}\}/g)].filter(([, s]) => /\b(gap|margin|padding|border|background|color)\w*:/i.test(s)).map(([s]) => `${f}: ${s}`),
  );
  assert.deepEqual(inline, []);
});

test("an example in an empty field says that it is one", () => {
  // a grey "4,000,000" looks like an amount that is already there, next to a button that does nothing
  const texts = pages.flatMap(([f, text]) => [...text.matchAll(/placeholder=("[^"]*"|\{.*\})/g)].flatMap(([, v]) => (v.match(/"[^"]*"|`[^`]*`/g) ?? [v]).map((s) => `${f}: ${s}`)));
  assert.ok(texts.length > 5);
  assert.deepEqual(texts.filter((t) => !/: ["`](e\.g\. |Up to |Search )/.test(t)), []);
});

// WCAG 2.2: words need 4.5 to 1 against what is behind them; the edge of something to press or fill in needs 3 to 1
const tokens = (selector) => Object.fromEntries([...(css.match(new RegExp(`${selector}\\s*\\{([^}]*)\\}`))?.[1] ?? "").matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));
const dark = tokens(":root");
const paper = { ...dark, ...tokens("\\.tag-card") };
assert.notEqual(paper["--text"], dark["--text"], "the colours of paper were not found");
function rgb(theme, value, behind) {
  const name = value.match(/^var\((--[\w-]+)\)$/)?.[1];
  if (name) return rgb(theme, theme[name], behind);
  if (value.startsWith("#")) return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
  const [r, g, b, a = 1] = value.match(/[\d.]+/g).map(Number);
  return [r, g, b].map((c, i) => c * a + (behind?.[i] ?? 0) * (1 - a));
}
const light = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
function contrast(theme, front, back) {
  const card = rgb(theme, "var(--surface)");
  const under = rgb(theme, `var(${back})`, card);
  const [hi, lo] = [light(rgb(theme, `var(${front})`, under)), light(under)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

test("words and edges can be seen, on the dark page and on paper", () => {
  for (const [name, theme] of Object.entries({ dark, paper })) {
    for (const back of ["--surface", "--well"]) {
      for (const front of ["--text", "--text-2", "--text-dim", "--link", "--bad"]) assert.ok(contrast(theme, front, back) >= 4.5, `${front} on ${back}, ${name}`);
      for (const front of ["--line-press", "--focus"]) assert.ok(contrast(theme, front, back) >= 3, `${front} on ${back}, ${name}`);
    }
    assert.ok(contrast(theme, "--on-red", "--madder") >= 4.5, "words on the red button");
  }
});
