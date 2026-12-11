import assert from "node:assert/strict";
import test from "node:test";
import { byName, search, searchAll, withSynonyms, type Entry } from "../plugins/emoji/search.ts";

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
