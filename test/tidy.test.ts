import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { emptyFolders, isEmpty } from "../plugins/tidy/empty.ts";

describe("Tidy", () => {
  test("a note is empty when it has nothing but whitespace", () => {
    assert.equal(isEmpty(""), true);
    assert.equal(isEmpty("\n \t\n"), true);
    assert.equal(isEmpty("---\n---\n"), false);
    assert.equal(isEmpty("# Title"), false);
  });

  test("only the outermost empty folders are given", () => {
    const folders = ["/", "a", "a/b", "a/b/c", "d", "d/e", "f", "g", "g/h"];
    const files = ["d/note.md", "f/image.png", "top.md"];
    // a holds only empty folders, so it goes with them. d keeps its note but loses e.
    assert.deepEqual(emptyFolders(folders, files), ["a", "d/e", "g"]);
    assert.deepEqual(emptyFolders(["/", "a"], ["a/b/deep.md"]), []);
  });
});
