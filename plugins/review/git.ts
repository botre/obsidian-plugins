import { execFile } from "node:child_process";
import { mkdir, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";

/** A changed file. `x` is its staged state and `y` its unstaged one, as in `git status`. */
export interface Item {
  path: string;
  x: string;
  y: string;
  /** The file's object in the last commit and in the index. Null when it is not there. */
  head: string | null;
  index: string | null;
}

export interface Status {
  items: Item[];
  conflicts: string[];
  ahead: number;
  behind: number;
  hasRemote: boolean;
}

export interface Backup {
  path: string;
  file: string;
  time: Date;
}

type Undo = () => Promise<void>;
type Content = Buffer | null;

const MISSING = /^0+$/;
const KEEP_BACKUPS_MS = 30 * 24 * 60 * 60 * 1000;

export const isDirty = (item: Item) => item.y !== ".";
export const isStaged = (item: Item) => item.x !== ".";

/** What a file will be once staged, unstaged or discarded. Git's next status replaces the guess. Null is unchanged. */
export function afterStage(item: Item): Item {
  if (!isDirty(item)) return item;
  const x = item.y === "?" ? (item.head ? "M" : "A") : item.x === "A" ? "A" : item.y;
  return { ...item, x, y: "." };
}
export function afterUnstage(item: Item): Item {
  if (!isStaged(item)) return item;
  const y = !item.head ? "?" : isDirty(item) ? item.y : item.x;
  return { ...item, x: ".", y, index: item.head };
}
export const afterDiscard = (item: Item): Item | null =>
  isDirty(item) && isStaged(item) ? { ...item, y: "." } : null;
const same = (a: Content, b: Content) => (a && b ? a.equals(b) : a === b);

/** Reads `git status --porcelain=v2 --branch -z`. */
export function parseStatus(output: string): Omit<Status, "hasRemote"> & { hasUpstream: boolean } {
  const items = new Map<string, Item>();
  const conflicts: string[] = [];
  let [ahead, behind, hasUpstream] = [0, 0, false];
  for (const line of output.split("\0")) {
    const fields = line.split(" ");
    if (line.startsWith("# branch.ab ")) {
      [ahead, behind] = [Math.abs(+fields[2]), Math.abs(+fields[3])];
      hasUpstream = true;
    } else if (line.startsWith("1 ")) {
      // A submodule is a repository of its own, so it is left alone.
      if (fields[2].startsWith("S")) continue;
      const path = fields.slice(8).join(" ");
      const [head, index] = [fields[6], fields[7]].map((hash) => (MISSING.test(hash) ? null : hash));
      items.set(path, { path, x: fields[1][0], y: fields[1][1], head, index });
    } else if (line.startsWith("u ")) {
      conflicts.push(fields.slice(10).join(" "));
    } else if (line.startsWith("? ") && !line.endsWith("/")) {
      const path = line.slice(2);
      // A file removed from the index but kept on disk is listed twice.
      const staged = items.get(path);
      if (staged) staged.y = "?";
      else items.set(path, { path, x: ".", y: "?", head: null, index: null });
    }
  }
  return { items: [...items.values()], conflicts, ahead, behind, hasUpstream };
}

export class Git {
  private root: string;
  private backups: string;

  private constructor(root: string, gitDir: string) {
    this.root = root;
    // Inside .git, copies are never committed, synced or shown in the vault.
    this.backups = join(gitDir, "botre-review");
  }

  /** Opens the repository of a vault, or returns null when the vault is not the top of one. */
  static async open(vault: string): Promise<Git | null> {
    const probe = new Git(vault, "");
    try {
      const top = (await probe.run(["rev-parse", "--show-toplevel"])).toString().replace(/\n$/, "");
      if ((await realpath(top)) !== (await realpath(vault))) return null;
      const dir = (await probe.run(["rev-parse", "--absolute-git-dir"])).toString().replace(/\n$/, "");
      return new Git(vault, dir);
    } catch {
      return null;
    }
  }

  private run(args: string[], input?: string, timeout = 60_000): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const env = {
        ...process.env,
        LC_ALL: "C",
        // Names such as "Notes [old].md" are names, not patterns.
        GIT_LITERAL_PATHSPECS: "1",
        // There is no terminal to answer in, so fail instead of waiting.
        GIT_TERMINAL_PROMPT: "0",
        GIT_EDITOR: "true",
      };
      const options = { cwd: this.root, env, timeout, encoding: "buffer" as const, maxBuffer: 2 ** 29 };
      const child = execFile("git", args, options, (error, stdout, stderr) => {
        if (!error) return resolve(stdout);
        const reason = error.killed ? "Git took too long" : stderr.toString().trim() || error.message;
        reject(new Error(reason));
      });
      child.stdin?.on("error", () => {});
      child.stdin?.end(input ?? "");
    });
  }

  private onPaths(args: string[], paths: string[]) {
    return this.run([...args, "--pathspec-from-file=-", "--pathspec-file-nul"], paths.join("\0"));
  }

  async status(): Promise<Status> {
    const args = ["status", "--porcelain=v2", "--branch", "--untracked-files=all", "--no-renames", "-z"];
    const [output, remotes] = await Promise.all([
      this.run(["--no-optional-locks", ...args]),
      this.run(["remote"]),
    ]);
    const { hasUpstream, ...status } = parseStatus(output.toString());
    const hasRemote = remotes.length > 0;
    if (!hasUpstream && hasRemote) {
      const count = this.run(["rev-list", "--count", "HEAD", "--not", "--remotes"]);
      status.ahead = await count.then(Number, () => 0);
    }
    return { ...status, hasRemote };
  }

  /** Reads stored objects by hash, in one go. */
  async objects(hashes: string[]): Promise<Map<string, Buffer>> {
    const found = new Map<string, Buffer>();
    if (!hashes.length) return found;
    const output = await this.run(["cat-file", "--batch"], hashes.join("\n") + "\n");
    let at = 0;
    for (const hash of hashes) {
      const end = output.indexOf("\n", at);
      const [, type, size] = output.toString("utf8", at, end).split(" ");
      at = end + 1;
      if (type !== "blob") throw new Error(`Git could not read ${hash}`);
      found.set(hash, output.subarray(at, at + +size));
      at += +size + 1;
    }
    return found;
  }

  async read(path: string): Promise<Content> {
    try {
      return await readFile(join(this.root, path));
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (code === "ENOENT" || code === "ENOTDIR") return null;
      throw error;
    }
  }

  private async write(path: string, content: Content) {
    const file = join(this.root, path);
    if (!content) return rm(file, { force: true });
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  }

  /** What the index holds for each path, as "mode hash". */
  private async entries(paths: string[]) {
    const all = new Map<string, string>();
    for (const line of (await this.run(["ls-files", "--stage", "-z"])).toString().split("\0")) {
      const tab = line.indexOf("\t");
      if (tab > 0) all.set(line.slice(tab + 1), line.slice(0, tab).split(" ").slice(0, 2).join(" "));
    }
    return new Map(paths.map((path) => [path, all.get(path)]));
  }

  /** Changes the index, and returns a way back. */
  private async changeIndex(paths: string[], change: () => Promise<unknown>): Promise<Undo> {
    const before = await this.entries(paths);
    await change();
    const after = await this.entries(paths);
    return async () => {
      const now = await this.entries(paths);
      if (paths.some((path) => now.get(path) !== after.get(path)))
        throw new Error("This was staged again since, so it cannot be undone");
      const lines = paths.map((path) => `${before.get(path) ?? `0 ${"0".repeat(40)}`}\t${path}\0`);
      await this.run(["update-index", "-z", "--index-info"], lines.join(""));
    };
  }

  stage(paths: string[]): Promise<Undo> {
    return this.changeIndex(paths, () => this.onPaths(["add", "--all"], paths));
  }

  unstage(paths: string[]): Promise<Undo> {
    return this.changeIndex(paths, () => this.onPaths(["reset", "--quiet"], paths));
  }

  /**
   * Drops unstaged changes. When there are none, drops the staged ones, back to the last commit.
   * A copy of the file is kept first.
   */
  async discard(item: Item): Promise<Undo> {
    const { path } = item;
    const before = await this.read(path);
    if (before) await this.backUp(path, before);
    const undoIndex = await this.changeIndex([path], async () => {
      if (isDirty(item)) {
        if (item.index) await this.onPaths(["restore", "--worktree"], [path]);
        else await this.write(path, null);
      } else if (item.head) {
        await this.onPaths(["restore", "--source=HEAD", "--staged", "--worktree"], [path]);
      } else {
        await this.onPaths(["reset", "--quiet"], [path]);
        await this.write(path, null);
      }
    });
    const after = await this.read(path);
    return async () => {
      if (!same(await this.read(path), after))
        throw new Error("This note changed since. Use the command to restore a discarded note instead");
      await undoIndex();
      await this.write(path, before);
    };
  }

  private async backUp(path: string, content: Buffer) {
    let stamp = Date.now();
    for (;;) {
      const file = join(this.backups, String(stamp), path);
      await mkdir(dirname(file), { recursive: true });
      try {
        return await writeFile(file, content, { flag: "wx" });
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
        stamp++;
      }
    }
  }

  /** Lists discarded notes, newest first, and deletes copies older than 30 days. */
  async discarded(): Promise<Backup[]> {
    const found: Backup[] = [];
    for (const stamp of await readdir(this.backups).catch(() => [])) {
      const folder = join(this.backups, stamp);
      if (!/^\d+$/.test(stamp)) continue;
      if (Date.now() - +stamp > KEEP_BACKUPS_MS) {
        await rm(folder, { recursive: true, force: true });
        continue;
      }
      for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const file = join(entry.parentPath, entry.name);
        found.push({ path: relative(folder, file), file, time: new Date(+stamp) });
      }
    }
    return found.sort((a, b) => +b.time - +a.time);
  }

  /** Puts a discarded note back. What is there now is kept as a copy. */
  async restore({ path, file }: Backup) {
    const content = await readFile(file);
    const now = await this.read(path);
    if (now && !same(now, content)) await this.backUp(path, now);
    await this.write(path, content);
  }

  async commit(message: string) {
    await this.run(["commit", "--quiet", "-m", message]);
  }

  async push() {
    const branch = (await this.run(["branch", "--show-current"])).toString().trim();
    if (!branch) throw new Error("There is no branch checked out, so there is nothing to push");
    const tracked = await this.run(["config", `branch.${branch}.merge`]).then(
      () => true,
      () => false,
    );
    const remotes = (await this.run(["remote"])).toString().trim().split("\n");
    const remote = remotes.includes("origin") ? "origin" : remotes[0];
    try {
      await this.run(tracked ? ["push"] : ["push", "-u", remote, branch], undefined, 120_000);
    } catch (error) {
      if (/\[rejected\]|non-fast-forward|fetch first/.test(String(error)))
        throw new Error("The remote has newer commits. Pull them first, then push again");
      throw error;
    }
  }
}
