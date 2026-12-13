/** A row in the list. The id of a folder ends in a slash, so it never equals that of a note. */
export interface Node {
  id: string;
  name: string;
  depth: number;
  isFolder: boolean;
}

export const isFolder = (id: string) => id.endsWith("/");
export const isInside = (id: string, folder: string) => isFolder(folder) && id.startsWith(folder);

/** The folders a path is in, outermost first: "a/b/c.md" is in "a/" and "a/b/". */
export function foldersOf(path: string) {
  const parts = path.split("/").slice(0, -1);
  return parts.map((_, i) => `${parts.slice(0, i + 1).join("/")}/`);
}

/** Sorts like the file explorer: folders before notes, and numbers by value. */
export function comparePaths(a: string, b: string) {
  const [left, right] = [a.split("/"), b.split("/")];
  for (let i = 0; ; i++) {
    const [leftEnds, rightEnds] = [i === left.length - 1, i === right.length - 1];
    if (leftEnds !== rightEnds) return leftEnds ? 1 : -1;
    const order = left[i].localeCompare(right[i], undefined, { numeric: true });
    if (order || leftEnds) return order;
  }
}

/** Lists sorted notes under their folders, and leaves out what is in a folded one. */
export function listTree(notes: { id: string; name: string }[], folded: ReadonlySet<string>): Node[] {
  const nodes: Node[] = [];
  const seen = new Set<string>();
  for (const { id, name } of notes) {
    const folders = foldersOf(id);
    let hidden = false;
    folders.forEach((folder, depth) => {
      if (!hidden && !seen.has(folder))
        nodes.push({ id: folder, name: folder.split("/").at(-2)!, depth, isFolder: true });
      seen.add(folder);
      hidden ||= folded.has(folder);
    });
    if (!hidden) nodes.push({ id, name, depth: folders.length, isFolder: false });
  }
  return nodes;
}
