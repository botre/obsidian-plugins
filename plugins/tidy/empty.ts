/** A note with nothing in it, or only spaces and blank lines. */
export const isEmpty = (text: string) => text.trim() === "";

/**
 * The folders left with no file anywhere inside them. Only the outermost is given, since
 * deleting a folder deletes what is in it.
 */
export function emptyFolders(folders: string[], files: string[]) {
  const full = new Set<string>();
  for (const file of files)
    for (let i = file.indexOf("/"); i !== -1; i = file.indexOf("/", i + 1)) full.add(file.slice(0, i));
  const empty = folders.filter((folder) => folder && folder !== "/" && !full.has(folder));
  const set = new Set(empty);
  return empty
    .filter((folder) => {
      for (let i = folder.lastIndexOf("/"); i > 0; i = folder.lastIndexOf("/", i - 1))
        if (set.has(folder.slice(0, i))) return false;
      return true;
    })
    .sort();
}
