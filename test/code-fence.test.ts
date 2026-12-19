import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { findWords, parseMeta } from "../plugins/code-fence/meta.ts";
import { pasteCode, pastedLanguage } from "../plugins/code-fence/paste.ts";
import { detectLanguage } from "../plugins/code-fence/detect.ts";

describe("Code fence", () => {
  test("the language of code is told from its text", () => {
    assert.equal(detectLanguage("def f(x):\n    return x"), "python");
    assert.equal(detectLanguage('{"a": 1}'), "json");
    assert.equal(detectLanguage("SELECT * FROM t"), "sql");
    assert.equal(detectLanguage("Note: buy milk\nand some eggs"), null);
  });

  test("settings after the language mark lines and words, and set a title and numbers", () => {
    assert.equal(parseMeta("python"), null);
    assert.equal(parseMeta(""), null);
    const meta = parseMeta('js {1,3-4} ins={5} del={6-7} title="a b.js" showLineNumbers=10 "x.y" /z+/');
    assert.ok(meta);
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
    assert.equal(parseMeta("js showLineNumbers")?.firstNumber, 1);
    assert.equal(parseMeta("js {1-999999999}")?.lines.size, 10_000);
    const emptyMatch = parseMeta("js /x*/");
    assert.ok(emptyMatch);
    assert.deepEqual(findWords("abc", emptyMatch.words), []);
  });

  test("only pasted code gets a language, not prose, web pages or Markdown", () => {
    assert.equal(pastedLanguage("def f(x):\n    return x", ""), "python");
    assert.equal(pastedLanguage("def f(x):\n    return x", "<pre><span>def</span></pre>"), "python");
    assert.equal(pastedLanguage("git push", ""), null);
    assert.equal(pastedLanguage("Run this:\ngit push", "<p>Run this:</p>"), null);
    assert.equal(pastedLanguage("```js\nlet x = 1\n```", ""), null);
    assert.equal(pastedLanguage("See [[Note]]\nnpm install x", ""), null);
  });

  /** Pastes into a note that has the cursor at `|`, and returns the note after each step. */
  function paste(note: string, text: string) {
    const at = note.indexOf("|");
    let state = EditorState.create({ doc: note.replace("|", ""), selection: { anchor: at } });
    const steps: string[] = [];
    const view = {
      get state() {
        return state;
      },
      dispatch(change: TransactionSpec) {
        state = state.update(change).state;
        steps.push(state.doc.toString());
      },
    };
    const clipboardData = { files: [], getData: (type: string) => (type === "text/plain" ? text : "") };
    pasteCode({ clipboardData, defaultPrevented: false, preventDefault() {} }, view);
    return { steps, after: state.doc.sliceString(state.selection.main.head) };
  }

  test("pasted code becomes a block on lines of its own, in two undo steps", () => {
    const code = "def f(x):\n    return x";
    const { steps, after } = paste("above\n|\nbelow", `\n${code}\n\n`);
    // The first step is what undo returns to.
    assert.deepEqual(steps, [`above\n${code}\nbelow`, `above\n\`\`\`python\n${code}\n\`\`\`\n\nbelow`]);
    assert.equal(after, "\nbelow");
    const untouched = [
      "some text |",
      "| some text",
      "```js\n|\n```",
      "```js\n|",
      "---\ntags: x\n|\n---\nbody",
    ];
    for (const note of untouched) assert.deepEqual(paste(note, code).steps, [], note);
    assert.deepEqual(paste("|", "Buy milk\nand eggs").steps, []);
  });
});
