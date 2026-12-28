import type { DatabaseSync } from "node:sqlite";

export type Value = string | number | null;

export interface Column {
  name: string;
  number: boolean;
  required: boolean;
  /** The only values it takes, from a check like `type IN ('buy', 'sell')`. */
  choices?: string[];
}

export interface Row {
  /** Null in a view, whose rows cannot be logged. */
  id: number | null;
  values: Record<string, Value>;
  /** When it was logged, newest first. Each is a date, or only a year. */
  log: string[];
}

export interface Table {
  name: string;
  columns: Column[];
  rows: Row[];
  /** Whether a table like `media_log` goes with it. */
  logged: boolean;
  /** False for a view. */
  editable: boolean;
}

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
const logOf = (name: string) => `${name}_log`;
const keyOf = (name: string) => `${name}_id`;

/** Loads SQLite the first time it is needed, so that it does not slow down the start of Obsidian. */
function open(uri: string, options: { timeout: number }) {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  return new DatabaseSync(uri, options);
}

/** Opens the file only for as long as it takes, so other programs can use it in between. */
function use<T>(path: string, readOnly: boolean, task: (db: DatabaseSync) => T): T {
  // Without this check, SQLite would create an empty database in place of a missing one.
  const db = open(`${pathToUri(path)}?mode=${readOnly ? "ro" : "rw"}`, { timeout: 3000 });
  try {
    return task(db);
  } finally {
    db.close();
  }
}

const pathToUri = (path: string) =>
  `file:${path.replaceAll("\\", "/").split("/").map(encodeURIComponent).join("/")}`;

function info(db: DatabaseSync, table: string) {
  return db
    .prepare('SELECT name, type, pk, "notnull" AS needed, dflt_value AS standard FROM pragma_table_info(?)')
    .all(table)
    .map((c) => ({
      name: String(c.name),
      type: String(c.type).toUpperCase(),
      key: Number(c.pk) > 0,
      required: Number(c.needed) === 1 && c.standard === null,
    }));
}

function list(db: DatabaseSync) {
  return db
    .prepare(
      "SELECT name, type, wr FROM pragma_table_list WHERE schema = 'main' AND type IN ('table', 'view') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name",
    )
    .all()
    .map((t) => ({ name: String(t.name), rowids: t.type === "table" && !Number(t.wr) }));
}

/** A log is a table named after another one, such as `media_log`, with its `media_id` and a `date`. */
function hasLog(db: DatabaseSync, table: string) {
  const names = info(db, logOf(table)).map((c) => c.name);
  return names.includes(keyOf(table)) && names.includes("date");
}

/** The tables and views to show. Logs are left out, since they show with the table they belong to. */
export function listTables(path: string): string[] {
  return use(path, true, (db) => {
    const names = list(db).map((t) => t.name);
    const logs = new Set(names.filter((name) => hasLog(db, name)).map(logOf));
    return names.filter((name) => !logs.has(name));
  });
}

export function readTable(path: string, name: string): Table {
  return use(path, true, (db) => {
    const table = list(db).find((t) => t.name === name);
    if (!table) throw new Error(`There is no table named ${name}`);
    const all = info(db, name);
    const sql = String(db.prepare("SELECT sql FROM sqlite_schema WHERE name = ?").get(name)?.sql ?? "");
    const keys = all.filter((c) => c.key);
    // SQLite numbers these rows by itself, so the number says nothing worth showing.
    const auto = keys.length === 1 && keys[0].type === "INTEGER" ? keys[0].name : null;
    const columns = all
      .filter((c) => c.name !== auto)
      .map((c) => ({
        name: c.name,
        number: /INT|REAL|FLOA|DOUB|NUM|DEC/.test(c.type),
        required: c.required,
        ...choicesOf(sql, c.name),
      }));
    const logged = table.rowids && hasLog(db, name);
    const logs = new Map<number, string[]>();
    if (logged)
      for (const entry of db
        .prepare(
          `SELECT ${quote(keyOf(name))} AS item, date FROM ${quote(logOf(name))} ORDER BY date DESC, rowid DESC`,
        )
        .all()) {
        const item = Number(entry.item);
        const dates = logs.get(item);
        if (dates) dates.push(String(entry.date));
        else logs.set(item, [String(entry.date)]);
      }
    // Read by position, so that a column named like the row number cannot replace it.
    const select = db.prepare(`SELECT ${table.rowids ? "rowid" : "NULL"}, * FROM ${quote(name)}`);
    select.setReturnArrays(true);
    const rows = (select.all() as unknown[] as unknown[][]).map(([key, ...cells]): Row => {
      const id = table.rowids ? Number(key) : null;
      const values: Record<string, Value> = {};
      all.forEach((c, i) => {
        if (c.name !== auto) values[c.name] = toValue(cells[i]);
      });
      return { id, values, log: id === null ? [] : (logs.get(id) ?? []) };
    });
    return { name, columns, rows, logged, editable: table.rowids };
  });
}

function choicesOf(sql: string, column: string): { choices?: string[] } {
  const name = column.replace(/[^\w]/g, "\\$&");
  const list = new RegExp(
    `CHECK\\s*\\(\\s*"?${name}"?\\s+IN\\s*\\(((?:\\s*'(?:[^']|'')*'\\s*,?)+)\\)`,
    "i",
  ).exec(sql);
  if (!list) return {};
  return { choices: [...list[1].matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replaceAll("''", "'")) };
}

function toValue(value: unknown): Value {
  if (value === null || typeof value === "string" || typeof value === "number") return value;
  return value instanceof Uint8Array ? `${value.length} bytes` : String(value);
}

/** Runs all of it or none of it. */
function change<T>(path: string, task: (db: DatabaseSync) => T): T {
  return use(path, false, (db) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = task(db);
      db.exec("COMMIT");
      return result;
    } catch (error) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw error;
    }
  });
}

function insertLog(db: DatabaseSync, table: string, id: number, date: string) {
  const same = db
    .prepare(`SELECT 1 FROM ${quote(logOf(table))} WHERE ${quote(keyOf(table))} = ? AND date = ?`)
    .get(id, date);
  if (same) throw new Error(`Already logged for ${date}`);
  db.prepare(`INSERT INTO ${quote(logOf(table))} (${quote(keyOf(table))}, date) VALUES (?, ?)`).run(id, date);
}

export function addLog(path: string, table: string, id: number, date: string) {
  change(path, (db) => insertLog(db, table, id, date));
}

export function removeLog(path: string, table: string, id: number, date: string) {
  change(path, (db) =>
    db
      .prepare(`DELETE FROM ${quote(logOf(table))} WHERE ${quote(keyOf(table))} = ? AND date = ?`)
      .run(id, date),
  );
}

/** Adds a row, with its first log entry when given a date, and returns its number. */
export function addRow(path: string, table: string, values: Record<string, Value>, date: string | null) {
  return change(path, (db) => {
    const names = Object.keys(values).filter((name) => values[name] !== null);
    const sql = names.length
      ? `(${names.map(quote).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`
      : "DEFAULT VALUES";
    const { lastInsertRowid } = db
      .prepare(`INSERT INTO ${quote(table)} ${sql}`)
      .run(...names.map((name) => values[name]));
    const id = Number(lastInsertRowid);
    if (date) insertLog(db, table, id, date);
    return id;
  });
}

/** Takes back a row that was just added. */
export function removeRow(path: string, table: string, id: number) {
  change(path, (db) => {
    if (hasLog(db, table))
      db.prepare(`DELETE FROM ${quote(logOf(table))} WHERE ${quote(keyOf(table))} = ?`).run(id);
    db.prepare(`DELETE FROM ${quote(table)} WHERE rowid = ?`).run(id);
  });
}
