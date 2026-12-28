import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test, type TestContext } from "node:test";
import { copyOf, isBehind, rebuild, writeCopy } from "../plugins/database/copy.ts";
import { addLog, addRow, listTables, readTable, removeLog, removeRow } from "../plugins/database/db.ts";
import {
  arrange,
  countTypes,
  dateOf,
  describeRow,
  findRows,
  findSame,
  isDate,
  parseValue,
  shownColumns,
  usedColumns,
} from "../plugins/database/rows.ts";

const SCHEMA = `
  CREATE TABLE media (id INTEGER PRIMARY KEY, type TEXT NOT NULL, title TEXT NOT NULL, artist TEXT, season REAL);
  CREATE TABLE media_log (id INTEGER PRIMARY KEY, media_id INTEGER NOT NULL REFERENCES media (id), date TEXT NOT NULL);
  CREATE TABLE todos (id INTEGER PRIMARY KEY, name TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0);
  CREATE VIEW repeats AS SELECT title FROM media WHERE id IN (SELECT media_id FROM media_log GROUP BY 1 HAVING count(*) > 1);
  INSERT INTO media VALUES
    (1, 'album', 'Encore', 'Céline', NULL), (2, 'tv', 'Lost', NULL, 1), (3, 'tv', 'Lost', NULL, 2), (4, 'movie', 'Heat', NULL, NULL);
  INSERT INTO media_log (media_id, date) VALUES (1, '2024'), (1, '2026-02-01'), (2, '2025'), (3, '2026');
`;

function make(t: TestContext) {
  // The odd folder name checks that paths are escaped.
  const folder = mkdtempSync(join(tmpdir(), "botre 100% #db?-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const path = join(folder, "vault.db");
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  db.close();
  return path;
}

describe("Database", () => {
  test("a log shows with its table, not as a table", (t) => {
    const path = make(t);
    assert.deepEqual(listTables(path), ["media", "repeats", "todos"]);
    const media = readTable(path, "media");
    assert.equal(media.logged, true);
    assert.deepEqual(media.rows[0], {
      id: 1,
      values: { type: "album", title: "Encore", artist: "Céline", season: null },
      log: ["2026-02-01", "2024"],
    });
    assert.equal(readTable(path, "todos").logged, false);
    const view = readTable(path, "repeats");
    assert.deepEqual(
      [view.editable, view.rows],
      [false, [{ id: null, values: { title: "Encore" }, log: [] }]],
    );
  });

  test("a missing database is not created", (t) => {
    const path = join(make(t), "..", "other.db");
    assert.throws(() => listTables(path));
    assert.throws(() => addLog(path, "media", 1, "2026"));
    assert.equal(existsSync(path), false);
  });

  test("logs and rows are added and taken back", (t) => {
    const path = make(t);
    const logs = (id: number) => readTable(path, "media").rows.find((r) => r.id === id)?.log;
    addLog(path, "media", 1, "2026-12-28");
    assert.deepEqual(logs(1), ["2026-12-28", "2026-02-01", "2024"]);
    assert.throws(() => addLog(path, "media", 1, "2026-12-28"), /Already logged/);
    removeLog(path, "media", 1, "2026-12-28");
    assert.deepEqual(logs(1), ["2026-02-01", "2024"]);

    const before = readTable(path, "media");
    const id = addRow(
      path,
      "media",
      { type: "movie", title: "It's; DROP TABLE media", artist: null },
      "2026",
    );
    assert.deepEqual(logs(id), ["2026"]);
    removeRow(path, "media", id);
    assert.deepEqual(readTable(path, "media"), before);

    addRow(path, "todos", { name: "Buy milk", done: null }, null);
    assert.deepEqual(readTable(path, "todos").rows[0].values, { name: "Buy milk", done: 0 });
  });

  test("a row that fails halfway leaves nothing behind", (t) => {
    const path = make(t);
    const before = readTable(path, "todos");
    assert.throws(() => addRow(path, "todos", { name: "Buy milk" }, "2026"));
    assert.deepEqual(readTable(path, "todos"), before);
  });

  test("rows are counted, searched, grouped and sorted", (t) => {
    const media = readTable(make(t), "media");
    assert.deepEqual(countTypes(media), [
      ["tv", 2],
      ["album", 1],
      ["movie", 1],
    ]);
    assert.deepEqual(usedColumns(media, "tv"), ["title", "season"]);
    assert.deepEqual(usedColumns(media, ""), ["title", "type", "artist", "season"]);
    assert.deepEqual(
      findRows(media, "", "celine 2024").map((r) => r.id),
      [1],
    );
    assert.deepEqual(findRows(media, "tv", "celine"), []);
    const ids = (sort: Parameters<typeof arrange>[2]) =>
      arrange(media, media.rows, sort).map((g) => [g.name, g.rows.map((r) => r.id)]);
    assert.deepEqual(ids(null), [
      ["2026", [1, 3]],
      ["2025", [2]],
      ["Not logged", [4]],
    ]);
    assert.deepEqual(ids({ column: "times", down: true }), [["", [1, 2, 3, 4]]]);
    const tv = findRows(media, "tv", "");
    assert.deepEqual(
      arrange(media, tv, null).map((g) => [g.name, g.rows.map((r) => r.id)]),
      [
        ["2026", [3]],
        ["2025", [2]],
      ],
    );
    // Empty cells stay last both ways.
    assert.deepEqual(ids({ column: "season", down: true }), [["", [3, 2, 1, 4]]]);
    assert.deepEqual(ids({ column: "season", down: false }), [["", [2, 3, 1, 4]]]);
  });

  test("a table with dates shows the newest first, and knows its choices", (t) => {
    const path = make(t);
    const db = new DatabaseSync(path);
    db.exec(`CREATE TABLE trades (id INTEGER PRIMARY KEY, date TEXT, type TEXT NOT NULL CHECK (type IN ('buy', 'sell part', 'it''s')), usd REAL);
      INSERT INTO trades VALUES (1, '2025-03-01', 'buy', 5), (2, '2026-01-02', 'buy', 5), (3, '2026-01-02', 'sell part', 1), (4, NULL, 'buy', 2);`);
    db.close();
    const trades = readTable(path, "trades");
    assert.deepEqual(trades.columns.find((c) => c.name === "type")?.choices, ["buy", "sell part", "it's"]);
    assert.equal(trades.columns.find((c) => c.name === "usd")?.choices, undefined);
    assert.deepEqual(shownColumns(trades, ""), ["date", "type", "usd"]);
    assert.deepEqual(
      arrange(trades, trades.rows, null).map((g) => [g.name, g.rows.map((r) => r.id)]),
      [
        ["2026", [3, 2]],
        ["2025", [1]],
        ["No date", [4]],
      ],
    );
  });

  test("columns that do not fit share one when all types are listed", (t) => {
    const media = readTable(make(t), "media");
    assert.deepEqual(shownColumns(media, ""), ["title", "type", "artist", "season"]);
    const extra = ["a", "b", "c", "d", "e"].map((name) => ({ name, number: false, required: false }));
    const wide = {
      ...media,
      columns: [...media.columns, ...extra],
      rows: media.rows.map((r) => ({
        ...r,
        values: { ...r.values, a: "1", b: "2", c: "3", d: "4", e: "5" },
      })),
    };
    assert.deepEqual(shownColumns(wide, ""), ["title", "type", "details"]);
    assert.deepEqual(shownColumns(wide, "tv"), ["title", "season", "a", "b", "c", "d", "e"]);
    assert.equal(describeRow(wide, wide.rows[1]), "Season 1 · 1 · 2 · 3 · 4 · 5");
    assert.equal(describeRow(media, media.rows[0]), "Céline");
  });

  test("a row that is already there is found", (t) => {
    const media = readTable(make(t), "media");
    assert.equal(findSame(media, { type: "album", title: "encore", artist: "Celine" })?.id, 1);
    assert.equal(findSame(media, { type: "tv", title: "Lost", season: 2 })?.id, 3);
    assert.equal(findSame(media, { type: "tv", title: "Lost", season: 3 }), undefined);
    assert.equal(findSame(media, { type: "movie", title: "Encore" }), undefined);
  });

  test("typed values and dates are checked", () => {
    assert.equal(parseValue(" 7.5 ", true), 7.5);
    assert.equal(parseValue("1999", false), "1999");
    assert.equal(parseValue("  ", true), null);
    assert.throws(() => parseValue("two", true));
    assert.equal(dateOf(1, new Date(2026, 0, 1, 0, 30)), "2025-12-31");
    assert.deepEqual(["2026", "2026-12-28", "2026-02-30", "26", ""].map(isDate), [
      true,
      true,
      false,
      false,
      false,
    ]);
  });

  test("the text copy matches sqlite3, and makes the database again", async (t) => {
    const path = make(t);
    assert.equal(await writeCopy(path), false, "no copy unless there is one already");
    assert.equal(existsSync(copyOf(path)), false);
    assert.equal(isBehind(path), false, "nor is one asked for");
    writeFileSync(copyOf(path), "");
    utimesSync(copyOf(path), 0, 0);
    assert.equal(isBehind(path), true);
    assert.equal(await writeCopy(path), true);
    assert.equal(isBehind(path), false);
    utimesSync(copyOf(path), 0, 0);
    assert.equal(await writeCopy(path), false);
    assert.equal(isBehind(path), false, "the same text counts as up to date");
    assert.equal(
      readFileSync(copyOf(path), "utf8"),
      execFileSync("sqlite3", [path, ".dump"], { encoding: "utf8" }),
    );

    const before = readTable(path, "media");
    await assert.rejects(rebuild(path), /already there/);
    rmSync(path);
    await rebuild(path);
    assert.deepEqual(readTable(path, "media"), before);
  });

  test("a damaged database does not replace its text copy", async (t) => {
    const path = make(t);
    const db = new DatabaseSync(path);
    db.exec(
      "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 3000) INSERT INTO todos (name) SELECT 'todo ' || i FROM n",
    );
    db.close();
    writeFileSync(copyOf(path), "good");
    writeFileSync(path, readFileSync(path).subarray(0, 20000));
    await assert.rejects(writeCopy(path));
    assert.equal(readFileSync(copyOf(path), "utf8"), "good");
  });

  test("a broken text copy does not make a database", async (t) => {
    const path = make(t);
    rmSync(path);
    writeFileSync(copyOf(path), "CREATE TABLE a (b);\nNOT SQL;\n");
    await assert.rejects(rebuild(path));
    assert.deepEqual([existsSync(path), existsSync(`${path}-new`)], [false, false]);
  });
});
