import { execFile } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { readFile, rename, rm, utimes, writeFile } from "node:fs/promises";

/** Where the text copy of a database lives, for Git. */
export const copyOf = (path: string) => path.replace(/\.db$/, ".sql");

function sqlite(args: string[], input = "") {
  return new Promise<string>((resolve, reject) => {
    const child = execFile("sqlite3", args, { maxBuffer: 2 ** 29 }, (error, stdout, stderr) => {
      if (!error) resolve(stdout);
      else if (error.code === "ENOENT") reject(new Error("Install sqlite3 to keep a text copy for Git"));
      else reject(new Error(stderr.trim() || error.message));
    });
    // When sqlite3 stops early, the callback above says why.
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}

/** Whether the database has a text copy and changed after it. Only looks at the times, so it costs nothing. */
export function isBehind(path: string): boolean {
  const [db, copy] = [path, copyOf(path)].map((file) => statSync(file, { throwIfNoEntry: false }));
  return Boolean(db && copy && db.mtimeMs > copy.mtimeMs);
}

/** Refreshes the text copy, if there is one. Uses sqlite3, so that a Git hook writes the very same text. */
export async function writeCopy(path: string): Promise<boolean> {
  const copy = copyOf(path);
  if (!existsSync(path) || !existsSync(copy)) return false;
  // A dump of a damaged database can look complete, so check it first.
  const state = await sqlite(["-readonly", path, "PRAGMA integrity_check"]);
  if (state.trim() !== "ok") throw new Error("The database is damaged");
  const text = await sqlite(["-readonly", path, ".dump"]);
  if (text === (await readFile(copy, "utf8"))) {
    // So that the next start sees that it is up to date.
    await utimes(copy, new Date(), new Date());
    return false;
  }
  await writeFile(copy, text);
  return true;
}

/** Makes a missing database again from its text copy, such as after a clone. */
export async function rebuild(path: string) {
  if (existsSync(path)) throw new Error("The database is already there");
  const draft = `${path}-new`;
  try {
    await rm(draft, { force: true });
    await sqlite(["-bail", draft], await readFile(copyOf(path), "utf8"));
    await rename(draft, path);
  } finally {
    await rm(draft, { force: true });
  }
}
