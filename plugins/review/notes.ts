import type { Row } from "./diff.ts";

/** A comment on one or more lines, or on the whole note when there is no quote. */
export interface ReviewNote {
  id: number;
  path: string;
  quote: string | null;
  line: number;
  text: string;
}

/** The text that "Copy all" puts on the clipboard. */
export const notesToText = (notes: ReviewNote[]) =>
  notes
    .map(({ path, quote, text }) =>
      [
        path,
        ...(quote === null ? [] : quote.split("\n").map((line) => `> ${line}`.trimEnd())),
        `Note: ${text}`,
      ].join("\n"),
    )
    .join("\n\n");

export const rowText = (row: Row) => row.after?.text ?? row.before?.text ?? "";

/** Finds the first row a comment is about, since edits elsewhere move lines. Returns -1 when it is gone. */
export function findRow(rows: Row[], { quote, line }: Pick<ReviewNote, "quote" | "line">) {
  const wanted = (quote ?? "").split("\n");
  let found = -1;
  for (let at = 0; at + wanted.length <= rows.length; at++) {
    if (!wanted.every((text, i) => rowText(rows[at + i]) === text)) continue;
    if (found < 0 || Math.abs(at - line) < Math.abs(found - line)) found = at;
  }
  return found;
}

export const lineCount = (quote: string | null) => (quote === null ? 0 : quote.split("\n").length);

export type Kind = "A" | "D" | "M";

export const noteName = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "");

export function suggestMessage(notes: { path: string; kind: Kind }[]) {
  if (!notes.length) return "Update Obsidian settings";
  const kinds = new Set(notes.map((note) => note.kind));
  const verb = kinds.size > 1 ? "Update" : { A: "Add", D: "Delete", M: "Update" }[notes[0].kind];
  const names = notes.map((note) => noteName(note.path));
  const list =
    names.length < 3 ? names.join(" and ") : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
  return `${verb} ${list}`;
}
