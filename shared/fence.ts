export interface Fence {
  start: number;
  end: number;
  /** Everything after the opening marks, so the language and any settings. */
  language: string;
  content: string;
}

const OPEN = /^ {0,3}(`{3,}|~{3,})\s*([^`]*)$/;

function scan(lines: string[]) {
  const fences: Fence[] = [];
  for (let start = 0; start < lines.length; start++) {
    const open = OPEN.exec(lines[start]);
    if (!open) continue;
    const close = new RegExp(`^ {0,3}${open[1][0]}{${open[1].length},}\\s*$`);
    let end = start + 1;
    while (end < lines.length && !close.test(lines[end])) end++;
    fences.push({ start, end, language: open[2].trim(), content: lines.slice(start + 1, end).join("\n") });
    start = end;
  }
  return fences;
}

/** Top-level fenced blocks. Line numbers are zero-based; unclosed blocks are ignored. */
export const findFences = (lines: string[]): Fence[] => scan(lines).filter(({ end }) => end < lines.length);

/** Whether a line sits in a fenced block, including one that is not closed yet. */
export const isFenced = (lines: string[], line: number): boolean =>
  scan(lines).some(({ start, end }) => line >= start && line <= end);
