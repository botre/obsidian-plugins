import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { changedRange } from "../plugins/formatter/change.ts";
import { format } from "../plugins/formatter/engine.ts";

describe("Formatter", () => {
  // What the formatter writes ends up in the note, so it must not damage Obsidian's own syntax.
  test("formatting keeps Obsidian syntax", async () => {
    const note = `---
aliases:
  - One
---

A [[Note|link]], an ![[image.png|300]], a ==mark==, $a_1 * b_2$ and a #tag.

> [!note] Title
> Body

$$
x_1 * y_1
$$

| Link           | B   |
| -------------- | --- |
| [[Note\\|text]] | b   |

\`\`\`chessboard
moves: 1. e4   e5
\`\`\`

\`\`\`python {1} title="a.py"
x=1
\`\`\`
`;
    assert.equal((await format(note, 0)).formatted, note);
  });

  test("formatting tidies, and keeps the cursor in place", async () => {
    const note = "* one\n* two\n\n```js\nlet x   =  1\n```\n";
    const { formatted, cursorOffset } = await format(note, note.indexOf("two"));
    assert.equal(formatted, "- one\n- two\n\n```js\nlet x = 1;\n```\n");
    assert.equal(cursorOffset, formatted.indexOf("two"));
    assert.equal((await format(formatted, 0)).formatted, formatted);
  });

  test("only the part that changed is replaced in the editor", () => {
    const apply = (before: string, after: string) => {
      const { from, to, text } = changedRange(before, after);
      return before.slice(0, from) + text + before.slice(to);
    };
    assert.deepEqual(changedRange("* one\n* two\n", "* one\n- two\n"), { from: 6, to: 7, text: "-" });
    assert.deepEqual(changedRange("same", "same"), { from: 4, to: 4, text: "" });
    // A repeated letter at the edge is counted once, so the ends never cross.
    assert.deepEqual(changedRange("aa", "aaa"), { from: 2, to: 2, text: "a" });
    for (const [before, after] of [
      ["", "x"],
      ["x", ""],
      ["abcabc", "abc"],
      ["x  =  1\n", "x = 1;\n"],
    ])
      assert.equal(apply(before, after), after, JSON.stringify([before, after]));
  });
});
