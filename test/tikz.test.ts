import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { explain } from "../plugins/tikz/explain.ts";

describe("TikZ", () => {
  test("a TeX error points at its line and column in the note", () => {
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

  test("common mistakes come with a hint", () => {
    const source = "\\draw[thik] (0,0);\n\\draw (a) -- (b);\n";
    const hint = (log: string) => {
      const { what, hint, line, column } = explain(source, log, [1, 2]);
      return [what, hint, line, column];
    };
    assert.deepEqual(
      hint(
        "! Package pgfkeys Error: I do not know the key '/tikz/thik', to which you passed ''.\nl.1 \\draw[thik]\n",
      ),
      ['There is no option called "thik"', "Did you mean thick?", 1, 6],
    );
    assert.deepEqual(
      hint("! Package pgf Error: No shape named `a' is known.\nl.2 \\draw (a)\n").slice(0, 3),
      ['There is no node named "a"', "Name a node before you use it.", 2],
    );
    assert.equal(hint("! LaTeX Error: File `nope.sty' not found.\n")[0], "nope.sty is not included");
    assert.equal(hint("! Something new happened.\nl.2 \\draw (a)\n")[1], "Something new happened.");
  });
});
