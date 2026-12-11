import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import test from "node:test";
import { findWords, parseMeta } from "../plugins/code-fence/meta.ts";
import { pastedLanguage } from "../plugins/code-fence/paste.ts";
import { detectLanguage } from "../plugins/code-fence/detect.ts";
import { legalMoves, parseBlock, playMove } from "../plugins/chessboard/parse.ts";
import { byName, search, searchAll, withSynonyms, type Entry } from "../plugins/emoji/search.ts";
import { fixTitles } from "../plugins/plotly/chart.ts";
import { compile, parsePlot, plotSpec } from "../plugins/plotly/plot.ts";
import { explain } from "../plugins/tikz/explain.ts";
import { findFences, isFenced } from "../shared/fence.ts";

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

test("formulas", () => {
  const value = (source: string, x = 0) => compile(source).formula({ x });
  assert.equal(value("2x^2 + 1", 3), 19);
  assert.equal(value("-x^2", 3), -9);
  assert.equal(value("2^3^2"), 512);
  assert.equal(value("1 - 2 - 3"), -4);
  assert.equal(value("12 / 2 / 3"), 2);
  assert.equal(value("max(0, x)(x + 1)", 2), 6);
  assert.equal(value("2pi"), 2 * Math.PI);
  for (const bad of ["sin x", "(1", "1 +", "x $ 2", "2 3)", ""]) assert.throws(() => compile(bad), bad);
});

test("plots", () => {
  const plot = parsePlot("title: Wave\nx = -2pi..2pi\ny = a*sin(x) # wave\nf(x) = x^2\na = 1 [0, 3]\nb = 2");
  assert.deepEqual(
    [plot.title, plot.curves.map((c) => c.label), plot.knobs, plot.values],
    ["Wave", ["a*sin(x)", "f(x)"], [{ name: "a", min: 0, max: 3 }], { a: 1, b: 2 }],
  );
  assert.throws(() => parsePlot("y = a*x"), /Give a a value/);
  assert.throws(() => parsePlot("x = 5..1\ny = x"), /must go up/);
  assert.throws(() => parsePlot("a = 1"), /Write a formula/);
  assert.throws(() => parsePlot("sin = 1\ny = x"), /already has a meaning/);
  const { data, layout } = plotSpec(parsePlot("y = 1/x"), {});
  assert.ok(data![0].y.includes(null));
  assert.ok(layout.yaxis.range[1] < 50);
});

test("playing on a chessboard", () => {
  const start = parseBlock("").steps[0].fen;
  assert.deepEqual([...legalMoves(start).get("e2")!], ["e3", "e4"]);
  assert.equal(playMove(start, "e2", "e4").label, "1. e4");
  assert.equal(legalMoves("8/8/8/8/8/8/8/8 w - - 0 1").size, 0);
  assert.match(playMove("8/P6k/8/8/8/8/8/K7 w - - 0 1", "a7", "a8").san!, /a8=Q/);
});

test("code block settings", () => {
  assert.equal(parseMeta("python"), null);
  assert.equal(parseMeta(""), null);
  const meta = parseMeta('js {1,3-4} ins={5} del={6-7} title="a b.js" showLineNumbers=10 "x.y" /z+/')!;
  assert.deepEqual(
    [...meta.lines],
    [
      [1, "mark"],
      [3, "mark"],
      [4, "mark"],
      [5, "ins"],
      [6, "del"],
      [7, "del"],
    ],
  );
  assert.deepEqual([meta.title, meta.firstNumber], ["a b.js", 10]);
  assert.deepEqual(findWords("x.y xxy zz", meta.words), [
    [0, 3],
    [8, 10],
  ]);
  assert.equal(parseMeta("js showLineNumbers")!.firstNumber, 1);
  assert.equal(parseMeta("js {1-999999999}")!.lines.size, 10_000);
  assert.deepEqual(findWords("abc", parseMeta("js /x*/")!.words), []);
});

test("fenced lines", () => {
  const lines = ["a", "```js", "x", "```", "b", "```", "open"];
  assert.deepEqual(
    lines.map((_, i) => isFenced(lines, i)),
    [false, true, true, true, false, true, true],
  );
});

test("pasted code", () => {
  assert.equal(pastedLanguage("def f(x):\n    return x", ""), "python");
  assert.equal(pastedLanguage("def f(x):\n    return x", "<pre><span>def</span></pre>"), "python");
  assert.equal(pastedLanguage("git push", ""), null);
  assert.equal(pastedLanguage("Run this:\ngit push", "<p>Run this:</p>"), null);
  assert.equal(pastedLanguage("```js\nlet x = 1\n```", ""), null);
  assert.equal(pastedLanguage("See [[Note]]\nnpm install x", ""), null);
});

test("TikZ errors", () => {
  const source = "\\begin{document}\n\n  \\drw (0,0);\n\\end{document}";
  const error = explain(source, "! Undefined control sequence.\nl.2 \\drw\n         (0,0);\n? ", [1, 3, 4]);
  assert.deepEqual(
    [error.what, error.hint, error.line, error.column],
    ["TeX does not know \\drw", "Did you mean \\draw?", 3, 5],
  );
  const path = explain(
    "a\n\\draw (0,0)\n\\draw (1,1);",
    "! Package tikz Error: Giving up on this path. Did you forget a semicolon?.\nl.3 \\draw\n",
    [1, 2, 3],
  );
  assert.equal(path.line, 2);
  assert.equal(explain("x", "", [1]).line, undefined);
});

test("emoji by meaning, and symbols", () => {
  const emoji = withSynonyms(
    [
      ["⏰", "alarm_clock", "time"],
      ["🅰️", "a", "alphabet"],
    ],
    { deadline: "⏰" },
  );
  const symbols: Entry[] = [
    ["α", "alpha", ""],
    ["→", "right_arrow arrow", ""],
  ];
  assert.equal(searchAll(emoji, symbols, "deadline", [])[0][0], "⏰");
  assert.deepEqual(
    searchAll(emoji, symbols, "alpha", []).map(([e]) => e),
    ["α", "🅰️"],
  );
  assert.equal(searchAll(emoji, symbols, "arr", [])[0][0], "→");
});
