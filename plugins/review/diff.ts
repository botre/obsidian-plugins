/** A line of the note. A side is null when the line is not in that version. */
export interface Row {
  before: { line: number; text: string } | null;
  after: { line: number; text: string } | null;
  changed: boolean;
}

// Beyond this many comparisons a precise diff takes too long to wait for.
const LIMIT = 4_000_000;

/** Finds the longest run of matches, as pairs of positions. `score` is 0 when two items do not match. */
function align(n: number, m: number, score: (i: number, j: number) => number): [number, number][] {
  if (n * m > LIMIT) return [];
  const width = m + 1;
  const best = new Float32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) {
      const s = score(i, j);
      const skip = Math.max(best[(i + 1) * width + j], best[i * width + j + 1]);
      best[i * width + j] = s ? Math.max(skip, s + best[(i + 1) * width + j + 1]) : skip;
    }
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    const here = best[i * width + j];
    if (here === best[(i + 1) * width + j]) i++;
    else if (here === best[i * width + j + 1]) j++;
    else pairs.push([i++, j++]);
  }
  return pairs;
}

/** Like `align` for equal items, but skips the parts that are the same at both ends. */
function matches(a: string[], b: string[]): [number, number][] {
  const pairs: [number, number][] = [];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) pairs.push([start, start++]);
  let end = 0;
  const room = Math.min(a.length, b.length) - start;
  while (end < room && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const inner = align(a.length - start - end, b.length - start - end, (i, j) =>
    a[start + i] === b[start + j] ? 1 : 0,
  );
  for (const [i, j] of inner) pairs.push([start + i, start + j]);
  for (; end > 0; end--) pairs.push([a.length - end, b.length - end]);
  return pairs;
}

const tokens = (text: string) =>
  text.match(/\*\*[^*]+\*\*|\[\[[^\]]+\]\]|\s+|[\p{L}\p{N}_'’-]+|[^\s]/gu) ?? [];
const words = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? [];

/** How alike two lines are, from 0 to 1: the share of the shorter line's words that the other has too. */
function likeness(a: string[], b: string[]) {
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  if (!short.length) return 0;
  const left = [...long];
  let shared = 0;
  for (const word of short) {
    const at = left.indexOf(word);
    if (at < 0) continue;
    left.splice(at, 1);
    shared++;
  }
  return shared / short.length;
}

export function splitLines(text: string | null) {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  // The newline that ends a file does not start another line.
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** Puts new text in place of a line. Returns null when that line no longer reads as expected. */
export function replaceLine(note: string, line: number, before: string, after: string) {
  const lines = note.split("\n");
  const end = lines[line]?.endsWith("\r") ? "\r" : "";
  if (lines[line] !== before + end) return null;
  lines[line] = after.replaceAll("\n", `${end}\n`) + end;
  return lines.join("\n");
}

/** Lines two versions of a note up, so that a rewritten line sits beside the original. */
export function diffLines(before: string | null, after: string | null): Row[] {
  const [a, b] = [splitLines(before), splitLines(after)];
  const rows: Row[] = [];
  const add = (i: number | null, j: number | null, changed: boolean) =>
    rows.push({
      before: i === null ? null : { line: i, text: a[i] },
      after: j === null ? null : { line: j, text: b[j] },
      changed,
    });
  let [i, j] = [0, 0];
  for (const [nextI, nextJ] of [...matches(a, b), [a.length, b.length]]) {
    const [old, fresh] = [a.slice(i, nextI), b.slice(j, nextJ)];
    const [oldWords, freshWords] = [old.map(words), fresh.map(words)];
    const pairs = align(old.length, fresh.length, (x, y) => {
      const s = likeness(oldWords[x], freshWords[y]);
      return s >= 0.5 ? s : 0;
    });
    for (const [pairI, pairJ] of [...pairs, [old.length, fresh.length]]) {
      while (i < nextI - old.length + pairI) add(i++, null, true);
      while (j < nextJ - fresh.length + pairJ) add(null, j++, true);
      if (pairI < old.length) add(i++, j++, true);
    }
    if (nextI < a.length) add(i++, j++, false);
  }
  return rows;
}

/** Marks the words that differ between two versions of a line. */
export function diffWords(before: string, after: string): Merged[] {
  const [a, b] = [tokens(before), tokens(after)];
  const kept = matches(a, b);
  const merged: Merged[] = [];
  let [i, j] = [0, 0];
  const push = (kind: Merged["kind"], text: string) => {
    const last = merged.at(-1);
    if (text && last?.kind === kind) last.text += text;
    else if (text) merged.push({ kind, text });
  };
  for (const [index, [nextI, nextJ]] of [...kept, [a.length, b.length]].entries()) {
    push("removed", a.slice(i, nextI).join(""));
    push("added", b.slice(j, nextJ).join(""));
    if (index < kept.length) push("same", a[nextI]);
    [i, j] = [nextI + 1, nextJ + 1];
  }
  return joinAcrossSpaces(merged);
}

export interface Merged {
  kind: "same" | "removed" | "added";
  text: string;
}

/** Reads "old words" to "new text" as one change, not as two with a space between. */
function joinAcrossSpaces(parts: Merged[]): Merged[] {
  const result: Merged[] = [];
  let [removed, added] = ["", ""];
  const flush = () => {
    if (removed) result.push({ kind: "removed", text: removed });
    if (added) result.push({ kind: "added", text: added });
    [removed, added] = ["", ""];
  };
  parts.forEach((part, index) => {
    const between = !part.text.trim() && removed && added && index < parts.length - 1;
    if (part.kind === "removed") removed += part.text;
    else if (part.kind === "added") added += part.text;
    else if (between) {
      removed += part.text;
      added += part.text;
    } else {
      flush();
      const last = result.at(-1);
      if (last?.kind === "same") last.text += part.text;
      else result.push({ ...part });
    }
  });
  flush();
  return result;
}

/** Counts the words that were added and removed. */
export function countWords(rows: Row[]) {
  let [added, removed] = [0, 0];
  for (const { before, after, changed } of rows) {
    if (!changed) continue;
    for (const { kind, text } of diffWords(before?.text ?? "", after?.text ?? "")) {
      if (kind === "added") added += words(text).length;
      if (kind === "removed") removed += words(text).length;
    }
  }
  return { added, removed };
}
