import type { Row, Table, Value } from "./db.ts";

export const TYPE = "type";
export const TIMES = "times";
export const LOGGED = "logged";
export const DATE = "date";
/** Stands for all other columns at once, where rows of every type are listed together. */
export const DETAILS = "details";

export interface Sort {
  column: string;
  down: boolean;
}

export interface Group {
  /** Empty when the rows are not grouped. */
  name: string;
  rows: Row[];
}

const compare = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;

/** Lowercase without accents, so that `celine` finds `Céline`. */
export const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

const memory = new WeakMap<object, Map<string, unknown>>();

/** Works something out once per table or row. A change to the database makes new ones, so nothing goes stale. */
function once<T>(owner: object, key: string, make: () => T): T {
  let known = memory.get(owner);
  if (!known) memory.set(owner, (known = new Map()));
  if (!known.has(key)) known.set(key, make());
  return known.get(key) as T;
}

const isEmpty = (value: Value | undefined) => value === null || value === undefined || value === "";

/** The column that names a row. */
export function titleOf(table: Table): string {
  const names = table.columns.map((c) => c.name);
  return names.find((n) => n === "title" || n === "name") ?? names.find((n) => n !== TYPE) ?? "";
}

/** How many rows each type has, the largest first. Empty for a table without types. */
export const countTypes = (table: Table) => once(table, "types", () => count(table));

function count(table: Table): [type: string, count: number][] {
  if (!table.columns.some((c) => c.name === TYPE)) return [];
  const counts = new Map<string, number>();
  for (const { values } of table.rows) {
    const type = String(values[TYPE] ?? "");
    if (type) counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || compare(a[0], b[0]));
}

const ofType = (table: Table, type: string) =>
  type ? table.rows.filter(({ values }) => values[TYPE] === type) : table.rows;

/** The columns that the rows of a type use, with the one that names them first. */
export const usedColumns = (table: Table, type: string) =>
  once(table, `columns ${type}`, () => findUsed(table, type));

function findUsed(table: Table, type: string): string[] {
  const rows = ofType(table, type);
  const title = titleOf(table);
  return table.columns
    .map((c) => c.name)
    .filter((name) => name === title || rows.some(({ values }) => !isEmpty(values[name])))
    .filter((name) => !(type && name === TYPE))
    .sort((a, b) => Number(b === title) - Number(a === title));
}

/** More columns than this do not fit side by side. */
const MANY = 8;

/** The columns to show. All types together fill too many, so the rest share one. */
export function shownColumns(table: Table, type: string): string[] {
  const names = usedColumns(table, type);
  if (type || countTypes(table).length < 2 || names.length <= MANY) return names;
  return [titleOf(table), TYPE, DETAILS];
}

/** Everything a row holds besides its title and type, on one line. */
export function describeRow(table: Table, row: Row): string {
  return table.columns
    .filter(({ name }) => name !== TYPE && name !== titleOf(table) && !isEmpty(row.values[name]))
    .map(({ name, number }) => `${number ? `${label(name)} ` : ""}${row.values[name]}`)
    .join(" · ");
}

/** A column or type as a heading, so `media_id` becomes `Media id` and `tv` becomes `TV`. */
export const label = (name: string) => {
  const words = name.replaceAll("_", " ");
  return /^(id|tv|usd|eur|url)$/.test(words)
    ? words.toUpperCase()
    : words.charAt(0).toUpperCase() + words.slice(1);
};

/** Rows of a type that hold every word of the search. */
export function findRows(table: Table, type: string, search: string): Row[] {
  const words = fold(search).split(/\s+/).filter(Boolean);
  const rows = ofType(table, type);
  if (!words.length) return rows;
  return rows.filter((row) => {
    const text = once(row, "text", () =>
      fold([...Object.values(row.values), ...row.log].filter((v) => !isEmpty(v)).join("\n")),
    );
    return words.every((word) => text.includes(word));
  });
}

function compareCells(a: Value | undefined, b: Value | undefined, down: boolean) {
  // Empty cells stay at the end either way.
  if (isEmpty(a) || isEmpty(b)) return Number(isEmpty(a)) - Number(isEmpty(b));
  const order = typeof a === "number" && typeof b === "number" ? a - b : compare(String(a), String(b));
  return down ? -order : order;
}

/** Splits sorted rows by the year they start with. */
function byYear(rows: Row[], dateOfRow: (row: Row) => string, missing: string): Group[] {
  const groups: Group[] = [];
  for (const row of rows) {
    const name = dateOfRow(row).slice(0, 4) || missing;
    if (groups.at(-1)?.name !== name) groups.push({ name, rows: [] });
    groups.at(-1)?.rows.push(row);
  }
  return groups;
}

/**
 * Sorts by a column. Without one, the newest come first, by the last log entry or else by a date column, under a
 * heading for each year.
 */
export function arrange(table: Table, rows: Row[], sort: Sort | null): Group[] {
  // The whole table is sorted once, and a search only picks from it.
  const all = once(table, sort ? `sort ${sort.down} ${sort.column}` : "sort", () => sortAll(table, sort));
  const wanted = rows.length === table.rows.length ? null : new Set(rows);
  const sorted = wanted ? all.filter((row) => wanted.has(row)) : all;
  if (!sort && table.logged) return byYear(sorted, (row) => row.log[0] ?? "", "Not logged");
  if (!sort && isDated(table)) return byYear(sorted, dateIn, "No date");
  return [{ name: "", rows: sorted }];
}

const dateIn = (row: Row) => String(row.values[DATE] ?? "");

/** A view comes in the order it was written in, so its dates do not count. */
const isDated = (table: Table) => table.editable && table.columns.some((c) => c.name === DATE);

function sortAll(table: Table, sort: Sort | null): Row[] {
  if (sort) {
    const { column, down } = sort;
    const cell = (row: Row): Value => {
      if (column === TIMES) return row.log.length;
      if (column === LOGGED) return row.log[0] ?? null;
      return column === DETAILS ? describeRow(table, row) : row.values[column];
    };
    return table.rows
      .map((row) => ({ row, key: cell(row) }))
      .sort((a, b) => compareCells(a.key, b.key, down))
      .map(({ row }) => row);
  }
  if (table.logged) {
    const by = ["artist", "show", titleOf(table), "season", "episode"];
    return [...table.rows].sort((a, b) => {
      const [x, y] = [a.log[0] ?? "", b.log[0] ?? ""];
      if (x !== y) return x < y ? 1 : -1;
      for (const name of by) {
        const order = compareCells(a.values[name], b.values[name], false);
        if (order) return order;
      }
      return 0;
    });
  }
  if (!isDated(table)) return table.rows;
  return [...table.rows].sort((a, b) => {
    const [x, y] = [dateIn(a), dateIn(b)];
    if (x !== y) return x < y ? 1 : -1;
    return (b.id ?? 0) - (a.id ?? 0);
  });
}

/** How wide each column should be next to the others, in letters. */
export function columnWidths(table: Table, type: string, names: string[]): number[] {
  return once(table, `widths ${type}`, () => {
    const rows = ofType(table, type);
    // A sample says enough, however long the table is.
    const step = Math.max(1, Math.floor(rows.length / 300));
    const sample = rows.filter((_, i) => i % step === 0);
    return names.map((name) => {
      const lengths = sample
        .map((row) => (name === DETAILS ? describeRow(table, row) : String(row.values[name] ?? "")).length)
        .sort((a, b) => a - b);
      const usual = lengths[Math.floor(lengths.length * 0.9)] ?? 0;
      return Math.min(40, Math.max(label(name).length + 3, usual + 2));
    });
  });
}

/** A row with the same title and type, and nothing else that tells the two apart. */
export function findSame(table: Table, values: Record<string, Value>): Row | undefined {
  const title = titleOf(table);
  if (isEmpty(values[title])) return undefined;
  return table.rows.find((row) =>
    table.columns.every(({ name }) => {
      const [a, b] = [values[name], row.values[name]];
      if (isEmpty(a) || isEmpty(b)) return name !== title && name !== TYPE;
      return fold(String(a)) === fold(String(b));
    }),
  );
}

/** Turns what was typed into what the column holds. */
export function parseValue(text: string, number: boolean): Value {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (!number) return trimmed;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) throw new Error(`${trimmed} is not a number`);
  return value;
}

/** Today in local time, or some days before it. */
export function dateOf(daysAgo = 0, now = new Date()): string {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

/** Whether it is a real date, or only a year. */
export function isDate(text: string): boolean {
  if (/^\d{4}$/.test(text)) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const day = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(text);
}
