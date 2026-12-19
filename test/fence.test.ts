import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { findFences, isFenced } from "../shared/fence.ts";

describe("Fences", () => {
  test("closed blocks are found with their language and content", () => {
    const [a, b, ...rest] = findFences(["```", "x", "```", "````md", "```", "````", "```js", "open"]);
    assert.deepEqual([a.language, a.content, b.language, b.content, rest.length], ["", "x", "md", "```", 0]);
  });

  test("a line is fenced inside any block, even one not closed yet", () => {
    const lines = ["a", "```js", "x", "```", "b", "```", "open"];
    assert.deepEqual(
      lines.map((_, i) => isFenced(lines, i)),
      [false, true, true, true, false, true, true],
    );
  });

  test("tildes, longer fences and indented fences are read as CommonMark does", () => {
    const read = (note: string) => findFences(note.split("\n")).map((f) => [f.language, f.content]);
    assert.deepEqual(read("~~~py {1}\n```\n~~~"), [["py {1}", "```"]]);
    assert.deepEqual(read("````md\n```js\nx\n```\n````"), [["md", "```js\nx\n```"]]);
    assert.deepEqual(read("   ```js\nx\n  ```"), [["js", "x"]]);
    assert.deepEqual(read("    ```js\nx\n    ```"), []);
    assert.deepEqual(read("```inline``` text"), []);
  });
});
