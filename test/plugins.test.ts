import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import test from "node:test";
import { detectLanguage } from "../plugins/code-fence/detect.ts";
import { parseBlock } from "../plugins/chessboard/parse.ts";
import { byName, search, type Entry } from "../plugins/emoji/search.ts";
import { fixTitles } from "../plugins/plotly/chart.ts";
import { findFences } from "../shared/fence.ts";

test("colors are defined only in the theme palette", () => {
  const color = /#[0-9a-f]{3,8}\b(?!;?\/)|\b(rgb|hsl)a?\(\s*\d/gi;
  const theme = readFileSync("themes/Latte Ink/theme.css", "utf8");
  const [, afterPalette] = theme.split("/* Roles */");
  assert.deepEqual(afterPalette.match(color), null);
  for (const file of globSync("plugins/*/styles.css"))
    assert.deepEqual(readFileSync(file, "utf8").match(color), null, file);
});

test("every theme variable that is used is defined", () => {
  const theme = readFileSync("themes/Latte Ink/theme.css", "utf8");
  const defined = new Set([...theme.matchAll(/^\s+(--[\w-]+):/gm)].map((m) => m[1]));
  for (const [, name] of theme.matchAll(/var\((--[\w-]+)\)/g))
    assert.ok(defined.has(name) || /^--(font-text-size|size-)/.test(name), name);
});

test("spacing comes from the scale", () => {
  const raw = /^\s*(margin|padding|(row-|column-)?gap)[\w-]*:[^;]*\d(px|r?em)/gm;
  for (const file of globSync(["themes/*/theme.css", "plugins/*/styles.css"]))
    assert.deepEqual(readFileSync(file, "utf8").match(raw), null, file);
});

test("fences", () => {
  const [a, b, ...rest] = findFences(["```", "x", "```", "````md", "```", "````", "```js", "open"]);
  assert.deepEqual([a.language, a.content, b.language, b.content, rest.length], ["", "x", "md", "```", 0]);
});

test("languages", () => {
  assert.equal(detectLanguage("def f(x):\n    return x"), "python");
  assert.equal(detectLanguage('{"a": 1}'), "json");
  assert.equal(detectLanguage("SELECT * FROM t"), "sql");
  assert.equal(detectLanguage("Note: buy milk\nand some eggs"), null);
});

test("chess", () => {
  const line = parseBlock("orientation: black\nmoves: 1. e4 c5 2. Nf3");
  assert.deepEqual(
    line.steps.map((s) => s.label),
    ["Start", "1. e4", "1… c5", "2. Nf3"],
  );
  assert.equal(line.flipped, true);
  assert.equal(parseBlock("8/8/8/8/8/8/8/K6k w - - 0 1").steps.length, 1);
  assert.throws(() => parseBlock("moves: 1. e5"), /not a legal move/);
  assert.throws(() => parseBlock("fen: 8/8"), /not valid/);
});

test("emoji", () => {
  const entries: Entry[] = [
    ["🐐", "goat", "animal"],
    ["🏌️", "golfing", "sport"],
    ["🔥", "fire", "hot"],
  ];
  assert.equal(search(entries, "go", [])[0][0], "🐐");
  assert.equal(search(entries, "go", ["🏌️"])[0][0], "🏌️");
  assert.equal(byName(entries, "fire")?.[0], "🔥");
});

test("chart titles", () => {
  assert.deepEqual(fixTitles({ title: "T", xaxis: { title: "x" } }), {
    title: { text: "T" },
    xaxis: { title: { text: "x" } },
  });
});
