export interface Explanation {
  what: string;
  hint: string;
  /** Line in the source, counting from 1. Missing when TeX does not say. */
  line?: number;
  /** Where on that line TeX stopped reading. */
  column?: number;
  /** TeX's own words. */
  raw: string;
}

const COMMANDS =
  "draw fill filldraw shade path clip node coordinate foreach begin end usepackage usetikzlibrary tikzset pgfmathsetmacro addplot frac sqrt vec text mathbf mathrm left right sum int alpha beta gamma delta theta lambda mu pi sigma omega infty cdot times leq geq partial scriptsize small footnotesize tiny large";
const OPTIONS =
  "thick thin dashed dotted solid draw fill opacity rotate scale shift xshift yshift above below left right anchor circle rectangle rounded color red blue green black gray white orange yellow cyan magenta purple brown teal violet pink cycle smooth domain samples inner outer minimum pos midway near sloped bend pattern shade loosely densely ultra very";

/** Turns TeX's log into plain language. `lines` maps TeX's lines to lines in the note. */
export function explain(source: string, log: string, lines: number[]): Explanation {
  const raw = /^! (.*(?:\n(?!See|Type|l\.|\?|\s|<|\\).*)?)/m.exec(log)?.[1].replace(/\s+/g, " ").trim() ?? "";
  const where = /^l\.(\d+) (.*)/m.exec(log);
  const texLine = where ? Number(where[1]) : undefined;
  const read = where?.[2] ?? "";
  const at = (line: number | undefined) => (line === undefined ? undefined : lines[line - 1]);
  const text = source.split("\n");
  let line = at(texLine);
  let column: number | undefined;
  if (line !== undefined) {
    const indent = text[line - 1].length - text[line - 1].trimStart().length;
    // TeX repeats only the end of a long line, after "...".
    const piece = read.replace(/^\.\.\./, "").trimEnd();
    const found = text[line - 1].indexOf(piece);
    column = Math.max(0, (found === -1 ? indent : found) + piece.length - 1);
  }
  const result = (what: string, hint = ""): Explanation => ({ what, hint, line, column, raw });

  let match;
  if (/^Undefined control sequence/.test(raw)) {
    const name = /\\([a-z]+)\s*$/i.exec(read)?.[1];
    if (!name) return result("TeX does not know this command", "Check the spelling.");
    return result(`TeX does not know \\${name}`, suggest(name, COMMANDS, "\\"));
  }
  if (/Did you forget a semicolon/.test(raw)) {
    // TeX only notices when the next path begins, so the semicolon is missing at the end of the line before.
    const before = at(texLine && texLine - 1);
    if (before !== undefined && !/;\s*(%.*)?$/.test(text[before - 1])) {
      line = before;
      column = text[before - 1].trimEnd().length;
    }
    return result("A path is missing its semicolon", "Add ; at the end.");
  }
  if ((match = /I do not know the key '\/(?:tikz|pgf|pgfplots)\/([^']+)'/.exec(raw))) {
    const name = match[1].slice(match[1].lastIndexOf("/") + 1);
    const start = line === undefined ? -1 : text[line - 1].indexOf(name);
    if (start !== -1) column = start;
    return result(`There is no option called "${name}"`, suggest(name, OPTIONS));
  }
  if ((match = /No shape named [`']([^']+)'/.exec(raw))) {
    const start = line === undefined ? -1 : text[line - 1].indexOf(match[1]);
    if (start !== -1) column = start;
    return result(`There is no node named "${match[1]}"`, "Name a node before you use it.");
  }
  if ((match = /Unknown arrow tip kind [`']([^']+)'/.exec(raw)))
    return result(
      `There is no arrow tip called "${match[1]}"`,
      "You may need \\usetikzlibrary{arrows.meta}.",
    );
  if ((match = /File [`']([^']+)' not found/.exec(raw)))
    return result(`${match[1]} is not included`, "Only the bundled packages work.");
  if (/^Missing [}]|^Paragraph ended|^File ended|^Runaway/.test(raw))
    return result("A curly bracket is not closed", "Count the { and } on this line.");
  if (/^Too many }'s/.test(raw)) return result("There is a } too many", "Count the { and } on this line.");
  if (/^Missing \$ inserted/.test(raw))
    return result("Math needs dollar signs", "Put $ on both sides of it.");
  if (/^Extra }, or forgotten (\\endgroup|\$)|ended by \\end/.test(raw))
    return result("Something was opened but not closed", "Check that each \\begin has its \\end.");
  if ((match = /Environment (\w+) undefined/.exec(raw)))
    return result(`There is no environment called "${match[1]}"`, "Check the spelling, or load its package.");
  return result(raw ? "TeX could not read this" : "This diagram could not be drawn", raw);
}

function suggest(word: string, known: string, prefix = "") {
  let best = "";
  let distance = Math.min(3, Math.max(2, word.length / 2));
  for (const candidate of known.split(" ")) {
    const d = edits(word, candidate);
    if (d < distance) [best, distance] = [candidate, d];
  }
  return best ? `Did you mean ${prefix}${best}?` : "Check the spelling, or load the package it comes from.";
}

/** How many letters to add, remove or change to turn one word into the other. */
function edits(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
