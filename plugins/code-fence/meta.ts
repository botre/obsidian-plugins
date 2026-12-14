export type Mark = "mark" | "ins" | "del";

export interface Meta {
  title?: string;
  /** The number of the first line, when lines are numbered. */
  firstNumber?: number;
  /** Marked lines, counting from 1. */
  lines: Map<number, Mark>;
  words: RegExp[];
}

const PART =
  /\b(ins|del|mark)=\{([^}]*)\}|\btitle=(?:"([^"]*)"|'([^']*)')|\bshowLineNumbers(?:=(\d+)|\{(\d+)\})?(?![\w=])|\bstartLineNumber=(\d+)|\{([\d,\s-]*)\}|"([^"]+)"|\/((?:\\.|[^/\\])+)\//g;
const MAX_LINE = 10_000;

/**
 * Reads the settings after a block's language, in the form shared by Docusaurus, Expressive Code and
 * rehype-pretty-code. Returns null when there are none, and skips anything it does not know.
 */
export function parseMeta(info: string): Meta | null {
  const meta: Meta = { lines: new Map(), words: [] };
  let found = false;
  for (const part of info.replace(/^[^\s{]+/, "").matchAll(PART)) {
    found = true;
    const [text, kind, marked, title, quoted, number, braced, first, plain, word, pattern] = part;
    if (kind === "mark" || kind === "ins" || kind === "del") addLines(meta.lines, marked, kind);
    else if (plain !== undefined) addLines(meta.lines, plain, "mark");
    else if (word) meta.words.push(new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"));
    else if (pattern) {
      try {
        meta.words.push(new RegExp(pattern, "g"));
      } catch {
        // Not a valid pattern, which is normal while it is being typed.
      }
    } else if (text.startsWith("title")) meta.title = title ?? quoted;
    else if (first) meta.firstNumber = Number(first);
    else meta.firstNumber ??= Number(number ?? braced ?? 1);
  }
  return found ? meta : null;
}

function addLines(lines: Map<number, Mark>, ranges: string, mark: Mark) {
  for (const range of ranges.split(",")) {
    const [, from, to = from] = /^\s*(\d+)(?:\s*-\s*(\d+))?\s*$/.exec(range) ?? [];
    for (let n = Number(from); n <= Math.min(Number(to), MAX_LINE); n++) lines.set(n, mark);
  }
}

/** Where the marked words sit in a line of code. */
export function findWords(line: string, words: RegExp[]): [from: number, to: number][] {
  return words
    .flatMap((word) =>
      [...line.matchAll(word)].map((m): [number, number] => [m.index, m.index + m[0].length]),
    )
    .filter(([from, to]) => to > from)
    .sort((a, b) => a[0] - b[0])
    .filter(([from], i, all) => all.slice(0, i).every(([, to]) => to <= from));
}
