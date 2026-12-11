export interface Fence {
  start: number;
  end: number;
  language: string;
  content: string;
}

const OPEN = /^ {0,3}(`{3,}|~{3,})\s*([^`]*)$/;

/** Top-level fenced blocks. Line numbers are zero-based; unclosed blocks are ignored. */
export function findFences(lines: string[]): Fence[] {
  const fences: Fence[] = [];
  for (let start = 0; start < lines.length; start++) {
    const open = OPEN.exec(lines[start]);
    if (!open) continue;
    const close = new RegExp(`^ {0,3}${open[1][0]}{${open[1].length},}\\s*$`);
    let end = start + 1;
    while (end < lines.length && !close.test(lines[end])) end++;
    if (end === lines.length) break;
    fences.push({ start, end, language: open[2].trim(), content: lines.slice(start + 1, end).join("\n") });
    start = end;
  }
  return fences;
}
