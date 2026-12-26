import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test, type TestContext } from "node:test";
import {
  countWords,
  diffLines,
  diffWords,
  findGaps,
  followLines,
  replaceLine,
} from "../plugins/review/diff.ts";
import {
  afterDiscard,
  afterStage,
  afterUnstage,
  Git,
  isDirty,
  isStaged,
  parseStatus,
} from "../plugins/review/git.ts";
import { comparePaths, foldersOf, listTree } from "../plugins/review/tree.ts";
import { commentsToText, findRow } from "../plugins/review/comments.ts";
import { suggestMessage } from "../plugins/review/notes.ts";

describe("Review", () => {
  describe("diffs", () => {
    const lines = (before: string | null, after: string | null) =>
      diffLines(before, after).map((r) => [r.before?.text ?? null, r.after?.text ?? null, r.changed]);

    test("two versions line up side by side", () => {
      assert.deepEqual(lines("a\nb\nc\n", "a\nc\nd\n"), [
        ["a", "a", false],
        ["b", null, true],
        ["c", "c", false],
        [null, "d", true],
      ]);
      assert.deepEqual(lines(null, "x\n"), [[null, "x", true]]);
      assert.deepEqual(lines("x\n", null), [["x", null, true]]);
      assert.deepEqual(
        lines("a\r\nb\r\n", "a\nb\n").filter((r) => r[2]),
        [],
      );
      assert.deepEqual(lines("one\n\ntwo", "one\n\ntwo"), [
        ["one", "one", false],
        ["", "", false],
        ["two", "two", false],
      ]);
    });

    test("a rewritten line stays beside the original", () => {
      const rows = lines(
        "Intro.\nIt removes the oldest item.\nEnd.",
        "Intro.\nA new first line.\nIt removes the item that has gone unused for the longest time.\nEnd.",
      );
      assert.deepEqual(rows[1], [null, "A new first line.", true]);
      assert.equal(rows[2][0], "It removes the oldest item.");
      assert.match(String(rows[2][1]), /longest time/);
      assert.equal(rows.length, 4);
    });

    test("every line of both versions appears once, in order", () => {
      const pick = (seed: number) =>
        Array.from({ length: 40 }, (_, i) => ["a b", "b c", "", "c d e", "x"][(i * seed + (i >> 2)) % 5]);
      for (let seed = 1; seed < 40; seed++) {
        const [a, b] = [pick(seed), pick(seed + 3)];
        const rows = diffLines(a.join("\n") + "\n", b.join("\n") + "\n");
        const side = (key: "before" | "after") => rows.flatMap((r) => (r[key] ? [r[key].text] : []));
        assert.deepEqual([side("before"), side("after")], [a, b]);
        rows.flatMap((r) => r.before ?? []).forEach((r, i) => assert.equal(r.line, i));
        for (const r of rows)
          if (!r.changed) {
            assert.ok(r.before && r.after);
            assert.equal(r.before.text, r.after.text);
          }
      }
    });

    const numbered = (length: number) => Array.from({ length }, (_, i) => `line ${i}`);
    const gapsAfter = (length: number, changes: number[], keep: number[] = []) => {
      const before = numbered(length);
      const after = before.map((text, i) => (changes.includes(i) ? `${text} new` : text));
      const rows = diffLines(before.join("\n"), after.join("\n"));
      return findGaps(rows, (_, i) => keep.includes(i)).map(({ from, to }) => [from, to]);
    };

    test("a long note hides what is far from a change", () => {
      assert.deepEqual(gapsAfter(100, [50]), []);
      assert.deepEqual(gapsAfter(101, [50]), [
        [0, 47],
        [54, 101],
      ]);
      assert.deepEqual(gapsAfter(200, [0, 199]), [[4, 196]]);
      // Four lines between two changes are not worth hiding, and five are.
      assert.deepEqual(gapsAfter(101, [0, 11, 100]), [[15, 97]]);
      assert.deepEqual(gapsAfter(101, [0, 12, 100]), [
        [4, 9],
        [16, 97],
      ]);
      assert.deepEqual(gapsAfter(101, [0], [50]), [
        [4, 50],
        [51, 101],
      ]);
      assert.deepEqual(findGaps(diffLines(null, numbered(200).join("\n"))), []);
    });

    test("changes far apart in a huge note do not mark what is between them", () => {
      // Blank lines repeat, and one line moved, so not every line can be an anchor.
      const before = numbered(9000).map((text, i) => (i % 3 ? text : ""));
      const after = [...before];
      after[100] = "line 100 new";
      after[8000] = "line 8000 new";
      after.splice(6000, 0, ...after.splice(2000, 1));
      const rows = diffLines(before.join("\n"), after.join("\n"));
      assert.equal(rows.filter((r) => r.changed).length, 4);
      assert.equal(rows.length, 9001);
      assert.equal(findGaps(rows).length, 5);
    });

    test("opened lines are followed through an edit", () => {
      const before = numbered(10);
      const after = ["first", ...before.filter((_, i) => i !== 4)];
      const moved = followLines(new Set([3, 4, 5]), before.join("\n"), after.join("\n"));
      assert.deepEqual([...moved], [4, 5]);
      assert.deepEqual([...followLines(new Set([1]), before.join("\n"), null)], []);
    });

    test("only the words that changed are marked", () => {
      const marks = (a: string, b: string) => diffWords(a, b).map((p) => p.kind[0] + p.text);
      assert.deepEqual(marks("the first in is the last one", "the first in is the first one"), [
        "sthe first in is the ",
        "rlast",
        "afirst",
        "s one",
      ]);
      assert.deepEqual(marks("see old words here", "see new text here"), [
        "ssee ",
        "rold words",
        "anew text",
        "s here",
      ]);
      assert.deepEqual(marks("a **b** [[c]]", "a **d** [[c]] e"), [
        "sa ",
        "r**b**",
        "a**d**",
        "s [[c]]",
        "a e",
      ]);
      assert.deepEqual(countWords(diffLines("one two\nthree", "one 2\nthree four")), {
        added: 2,
        removed: 1,
      });
    });

    test("a line is replaced only while it reads as expected", () => {
      assert.equal(replaceLine("a\r\nb\r\n", 1, "b", "c\nd"), "a\r\nc\r\nd\r\n");
      assert.equal(replaceLine("a\nb", 1, "x", "c"), null);
      assert.equal(replaceLine("a", 5, "", "c"), null);
    });
  });

  describe("comments and the list", () => {
    test("review comments copy as text and find their lines again", () => {
      const comment = { id: 1, path: "a/Queue.md", quote: "Text", line: 4, text: "Check this" };
      assert.equal(
        commentsToText([comment, { ...comment, quote: null, text: "All of it" }]),
        "a/Queue.md\n> Text\nComment: Check this\n\na/Queue.md\nComment: All of it",
      );
      const rows = diffLines("x\ny\nx", "x\ny\nx");
      assert.equal(findRow(rows, { quote: "x", line: 3 }), 2);
      assert.equal(findRow(rows, { quote: "gone", line: 0 }), -1);
      assert.equal(findRow(rows, { quote: "y\nx", line: 0 }), 1);
      assert.equal(findRow(rows, { quote: "x\nx", line: 0 }), -1);
      assert.equal(
        commentsToText([{ ...comment, quote: "a\n\nb" }]),
        "a/Queue.md\n> a\n>\n> b\nComment: Check this",
      );
    });

    test("notes sort under their folders, which fold", () => {
      const ids = ["z.md", "b/10.md", "b/2.md", "b/c/x.md", "a/y.md"].sort(comparePaths);
      assert.deepEqual(ids, ["a/y.md", "b/c/x.md", "b/2.md", "b/10.md", "z.md"]);
      const show = (...folded: string[]) =>
        listTree(
          ids.map((id) => ({ id, name: id })),
          new Set(folded),
        ).map((n) => `${n.depth} ${n.id}`);
      const all = ["0 a/", "1 a/y.md", "0 b/", "1 b/c/", "2 b/c/x.md", "1 b/2.md", "1 b/10.md", "0 z.md"];
      assert.deepEqual(show(), all);
      assert.deepEqual(show("b/"), ["0 a/", "1 a/y.md", "0 b/", "0 z.md"]);
      assert.deepEqual(
        show("b/c/"),
        all.filter((n) => !n.includes("x.md")),
      );
      assert.deepEqual(foldersOf("a/b/c.md"), ["a/", "a/b/"]);
    });

    test("a commit message is suggested from the staged notes", () => {
      const all = (kind: "A" | "D" | "M", ...names: string[]) =>
        names.map((n) => ({ path: `s/${n}.md`, kind }));
      assert.equal(suggestMessage([]), "Update Obsidian settings");
      assert.equal(suggestMessage(all("A", "Queue", "LRU")), "Add Queue and LRU");
      assert.equal(suggestMessage([...all("A", "A", "B"), ...all("M", "C", "D")]), "Update A, B and 2 more");
    });
  });

  describe("git", () => {
    test("git status output is read into changes", () => {
      const z = "0".repeat(40);
      const h = "a".repeat(40);
      const status = parseStatus(
        [
          "# branch.ab +2 -1",
          `1 .M N... 100644 100644 100644 ${h} ${h} a note.md`,
          `1 D. N... 100644 000000 000000 ${h} ${z} b.md`,
          `1 .M SC.. 160000 160000 160000 ${h} ${h} module`,
          `u UU N... 100644 100644 100644 100644 ${h} ${h} ${h} both sides.md`,
          "? b.md",
          "? nested/",
          "",
        ].join("\0"),
      );
      assert.deepEqual([status.ahead, status.behind, status.conflicts], [2, 1, ["both sides.md"]]);
      assert.deepEqual(
        status.items.map((i) => [i.path, i.x, i.y, !!i.head, !!i.index]),
        [
          ["a note.md", ".", "M", true, true],
          ["b.md", "D", "?", true, false],
        ],
      );
    });

    /** A vault with one commit, in a temporary folder. */
    async function vault(
      t: TestContext,
      files: Record<string, string> = { "a.md": "one\n", "b.md": "two\n" },
    ) {
      const dir = mkdtempSync(join(tmpdir(), "review-"));
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "pipe" }).toString();
      const write = (path: string, text: string) => {
        mkdirSync(join(dir, path, ".."), { recursive: true });
        writeFileSync(join(dir, path), text);
      };
      git("init", "-q", "-b", "main");
      for (const [key, value] of [
        ["user.name", "Test"],
        ["user.email", "test@example.com"],
        ["commit.gpgsign", "false"],
      ])
        git("config", key, value);
      for (const [path, text] of Object.entries(files)) write(path, text);
      git("add", "-A");
      if (Object.keys(files).length) git("commit", "-qm", "Start");
      const repo = await Git.open(dir);
      assert.ok(repo);
      const read = (path: string) =>
        existsSync(join(dir, path)) ? readFileSync(join(dir, path), "utf8") : null;
      const item = async (path: string) => {
        const found = (await repo.status()).items.find((i) => i.path === path);
        assert.ok(found, path);
        return found;
      };
      return { dir, git, write, read, repo, item };
    }

    const NAMES = ["Notes [old]*.md", "café ☕.md", "-n.md", "a/b c/'q\".md", ":(top)x.md"];

    test("staging and unstaging, with awkward names", async (t) => {
      const { write, repo, git } = await vault(t);
      for (const name of NAMES) write(name, "x\n");
      write("Notes o.md", "must stay out\n");
      const undo = await repo.stage(NAMES);
      const staged = async () => (await repo.status()).items.filter(isStaged).map((i) => i.path);
      assert.deepEqual((await staged()).sort(), [...NAMES].sort());
      await undo();
      assert.deepEqual(await staged(), []);
      await repo.stage(NAMES);
      const undoUnstage = await repo.unstage(NAMES.slice(1));
      assert.deepEqual(await staged(), [NAMES[0]]);
      await undoUnstage();
      assert.equal((await staged()).length, NAMES.length);
      assert.equal(git("status", "--porcelain").match(/^\?\? /gm)?.length, 1);
    });

    test("an edit after staging comes back for review", async (t) => {
      const { write, repo, item } = await vault(t);
      write("a.md", "one staged\n");
      await repo.stage(["a.md"]);
      write("a.md", "one staged, then edited\n");
      const a = await item("a.md");
      assert.deepEqual([isStaged(a), isDirty(a)], [true, true]);
      assert.ok(a.head && a.index);
      const blobs = await repo.objects([a.head, a.index]);
      assert.deepEqual(
        [a.head, a.index].map((h) => blobs.get(h)?.toString()),
        ["one\n", "one staged\n"],
      );
      // Discarding drops the new edit and keeps what was staged.
      const undo = await repo.discard(a);
      assert.deepEqual([isStaged(await item("a.md")), isDirty(await item("a.md"))], [true, false]);
      await undo();
      assert.equal(isDirty(await item("a.md")), true);
    });

    test("discarding, undoing and restoring each kind of change", async (t) => {
      for (const stageFirst of [false, true]) {
        const { dir, write, read, repo, item } = await vault(t, { "a.md": "one\n", "gone.md": "two\n" });
        write("a.md", "changed\n");
        write("new/n.md", "new\n");
        rmSync(join(dir, "gone.md"));
        const paths = ["a.md", "new/n.md", "gone.md"];
        if (stageFirst) await repo.stage(paths);
        const state = async () => [
          ...(await repo.status()).items.map((i) => i.path + i.x + i.y),
          ...paths.map(read),
        ];
        const before = await state();
        const undos = [];
        for (const path of paths) undos.push(await repo.discard(await item(path)));
        assert.deepEqual(await state(), ["one\n", null, "two\n"]);
        assert.deepEqual((await repo.discarded()).map((b) => b.path).sort(), ["a.md", "new/n.md"]);
        for (const undo of undos.reverse()) await undo();
        assert.deepEqual(await state(), before);
      }
    });

    test("what is shown ahead of Git is what Git then does", async (t) => {
      for (const stageFirst of [false, true]) {
        const { dir, write, repo } = await vault(t, {
          "a.md": "one\n",
          "gone.md": "two\n",
          "both.md": "x\n",
        });
        write("a.md", "changed\n");
        write("n.md", "new\n");
        write("both.md", "staged\n");
        rmSync(join(dir, "gone.md"));
        await repo.stage(stageFirst ? ["a.md", "n.md", "gone.md", "both.md"] : ["both.md"]);
        write("both.md", "edited\n");
        const items = async () => (await repo.status()).items;
        const states = (list: { path: string; x: string; y: string }[]) =>
          list.map((i) => `${i.x}${i.y} ${i.path}`).sort();
        const start = await items();
        const paths = start.map((i) => i.path);
        const dirty = start.filter(isDirty).map((i) => i.path);
        const undo = await repo.stage(dirty);
        assert.deepEqual(states(await items()), states(start.map(afterStage)));
        const staged = await items();
        await repo.unstage(paths);
        assert.deepEqual(states(await items()), states(staged.map(afterUnstage)));
        await repo.stage(paths);
        await undo();
        for (const item of start) await repo.discard(item);
        assert.deepEqual(states(await items()), states(start.flatMap((i) => afterDiscard(i) ?? [])));
      }
    });

    test("undo and restore never overwrite newer text", async (t) => {
      const { write, read, repo, item } = await vault(t);
      write("a.md", "draft\n");
      const undo = await repo.discard(await item("a.md"));
      write("a.md", "written later\n");
      await assert.rejects(undo, /changed since/);
      assert.equal(read("a.md"), "written later\n");
      await repo.restore((await repo.discarded())[0]);
      assert.equal(read("a.md"), "draft\n");
      const kept = (await repo.discarded()).map((b) => readFileSync(b.file, "utf8"));
      assert.deepEqual(kept.sort(), ["draft\n", "written later\n"]);

      const undoStage = await repo.stage(["a.md"]);
      write("a.md", "staged by another tool\n");
      await repo.stage(["a.md"]);
      await assert.rejects(undoStage, /staged again/);
    });

    test("committing and pushing", async (t) => {
      const { dir, git, write, repo } = await vault(t);
      assert.equal((await repo.status()).hasRemote, false);
      const remote = join(dir, ".git", "remote.git");
      execFileSync("git", ["init", "-q", "--bare", remote]);
      git("remote", "add", "origin", remote);
      assert.equal((await repo.status()).ahead, 1);
      await repo.push();
      assert.equal((await repo.status()).ahead, 0);
      write("a.md", "more\n");
      write("b.md", "not yet\n");
      await repo.stage(["a.md"]);
      await repo.commit('Update "a" & $HOME');
      assert.equal(git("log", "-1", "--format=%s").trim(), 'Update "a" & $HOME');
      const { ahead, items } = await repo.status();
      assert.deepEqual([ahead, items.map((i) => i.path)], [1, ["b.md"]]);
      await repo.push();
      // Someone else pushes in the meantime.
      git("commit", "-q", "--allow-empty", "-m", "Elsewhere");
      git("push", "-q");
      git("reset", "-q", "--hard", "HEAD~1");
      git("commit", "-q", "--allow-empty", "-m", "Here");
      await assert.rejects(repo.push(), /newer commits/);
    });

    test("vaults that are not a repository of their own, and empty ones", async (t) => {
      const { dir, write } = await vault(t);
      write("sub/x.md", "x\n");
      assert.equal(await Git.open(join(dir, "sub")), null);
      const fresh = await vault(t, {});
      fresh.write("a.md", "x\n");
      await fresh.repo.stage(["a.md"]);
      await fresh.repo.unstage(["a.md"]);
      await fresh.repo.stage(["a.md"]);
      await fresh.repo.commit("First");
      assert.deepEqual((await fresh.repo.status()).items, []);
    });
  });
});
