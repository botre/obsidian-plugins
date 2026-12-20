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
