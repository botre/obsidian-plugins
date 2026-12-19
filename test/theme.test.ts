import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";

describe("Theme", () => {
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
});
