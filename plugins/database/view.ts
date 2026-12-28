import {
  FileSystemAdapter,
  FileView,
  Menu,
  Notice,
  setIcon,
  type TFile,
  type ViewStateResult,
} from "obsidian";
import { plural } from "../../shared/plural.ts";
import { statSync } from "node:fs";
import { RowList } from "./list.ts";
import { AddModal } from "./add.ts";
import { addLog, addRow, listTables, readTable, removeLog, removeRow, type Table, type Value } from "./db.ts";
import {
  arrange,
  columnWidths,
  countTypes,
  dateOf,
  describeRow,
  DETAILS,
  findRows,
  label,
  LOGGED,
  type Sort,
  TIMES,
  titleOf,
  shownColumns,
} from "./rows.ts";

export const VIEW = "botre-database";

export class DatabaseView extends FileView {
  allowNoFile = false;
  private names: string[] = [];
  private table: Table | null = null;
  private chosen = "";
  private type = "";
  private search = "";
  private sort: Sort | null = null;
  private top!: HTMLElement;
  private types!: HTMLElement;
  private list!: HTMLElement;
  private count!: HTMLElement;
  private rows: RowList | null = null;
  /** What the type buttons were last drawn for. */
  private drawnTypes: { table: Table; type: string } | null = null;
  /** The size and time of the file as it was last read. */
  private stamp = "";

  getViewType() {
    return VIEW;
  }

  getDisplayText() {
    return this.file?.basename ?? "Database";
  }

  getIcon() {
    return "database";
  }

  canAcceptExtension(extension: string) {
    return extension === "db";
  }

  async onOpen() {
    this.contentEl.addClass("botre-database");
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (file === this.file) this.refresh();
      }),
    );
    // A tab in the background waits until it is looked at.
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.refresh()));
  }

  onResize() {
    super.onResize();
    this.refresh();
    this.rows?.measure();
  }

  /** Reads the database again if it changed, and only while it is on screen. */
  private refresh() {
    if (this.file && this.containerEl.isShown() && this.readStamp() !== this.stamp) this.reload();
  }

  private readStamp() {
    try {
      const { mtimeMs, size } = statSync(this.path);
      return `${mtimeMs} ${size}`;
    } catch {
      return "";
    }
  }

  async onLoadFile(file: TFile) {
    await super.onLoadFile(file);
    this.reload();
  }

  async onUnloadFile(file: TFile) {
    this.contentEl.empty();
    this.rows = null;
    this.drawnTypes = null;
    this.table = null;
    await super.onUnloadFile(file);
  }

  getState() {
    return { ...super.getState(), table: this.chosen, type: this.type, sort: this.sort };
  }

  async setState(state: unknown, result: ViewStateResult) {
    const saved = typeof state === "object" && state !== null ? state : {};
    const read = (key: string): unknown => Reflect.get(saved, key);
    const [table, type, sort] = [read("table"), read("type"), read("sort")];
    if (typeof table === "string") this.chosen = table;
    if (typeof type === "string") this.type = type;
    if (typeof sort === "object" && sort !== null) {
      const column: unknown = Reflect.get(sort, "column");
      if (typeof column === "string") this.sort = { column, down: Reflect.get(sort, "down") === true };
    }
    await super.setState(state, result);
    if (this.table) this.reload();
  }

  private get path() {
    const { adapter } = this.app.vault;
    if (!this.file || !(adapter instanceof FileSystemAdapter)) throw new Error("No database is open");
    return adapter.getFullPath(this.file.path);
  }

  /** Reads the database again and keeps the place in the list. */
  private reload() {
    if (!this.file) return;
    const scroll = this.table ? this.list.scrollTop : 0;
    const before = this.names.join("\n");
    // Before reading, so that a change made meanwhile is not missed.
    this.stamp = this.readStamp();
    try {
      this.names = listTables(this.path);
      if (!this.names.includes(this.chosen)) this.chosen = this.names[0] ?? "";
      this.table = this.chosen ? readTable(this.path, this.chosen) : null;
    } catch (error) {
      this.table = null;
      this.showMessage("This database could not be read", error instanceof Error ? error.message : "");
      return;
    }
    if (!this.table) return this.showMessage("No tables yet", "Add one with sqlite3, and it shows up here.");
    if (!countTypes(this.table).some(([type]) => type === this.type)) this.type = "";
    if (!this.contentEl.contains(this.top)) this.build();
    else if (this.names.join("\n") !== before) this.drawTop();
    this.draw(scroll);
  }

  private showMessage(title: string, text: string) {
    this.rows = null;
    this.contentEl.empty();
    const el = this.contentEl.createDiv("botre-database-empty");
    el.createEl("h2", { text: title });
    el.createEl("p", { text });
  }

  private build() {
    this.contentEl.empty();
    this.top = this.contentEl.createDiv("botre-database-top");
    this.types = this.contentEl.createDiv("botre-database-types");
    this.drawnTypes = null;
    this.list = this.contentEl.createDiv("botre-database-list");
    this.list.addEventListener("scroll", () => this.rows?.update(), { passive: true });
    this.list.addEventListener("click", (event) => {
      const button = event.target instanceof Element && event.target.closest("td button");
      const row = button ? this.rows?.rowOf(event.target) : null;
      if (row && row.id !== null) this.log(row.id, dateOf());
    });
    this.list.addEventListener("contextmenu", (event) => this.openMenu(event));
    this.list.addEventListener("mouseover", ({ target }) => {
      // Long text is cut off to keep every row equally high.
      if (target instanceof HTMLTableCellElement && target.scrollWidth > target.clientWidth)
        target.title = target.getText();
    });
    this.drawTop();
  }

  private drawTop() {
    this.top.empty();
    if (this.names.length > 1) {
      const select = this.top.createEl("select", { cls: "dropdown", attr: { "aria-label": "Table" } });
      for (const name of this.names) select.createEl("option", { text: label(name), value: name });
      select.value = this.chosen;
      select.addEventListener("change", () => {
        this.chosen = select.value;
        this.type = "";
        this.sort = null;
        this.reload();
        this.app.workspace.requestSaveLayout();
      });
    }
    const search = this.top.createEl("input", {
      type: "search",
      placeholder: "Search",
      value: this.search,
    });
    search.addEventListener("input", () => {
      this.search = search.value;
      this.draw();
    });
    this.count = this.top.createSpan("botre-database-count");
    const add = this.top.createEl("button", { cls: "mod-cta", text: "Add" });
    add.addEventListener("click", () => this.openAdd());
    if (this.table) add.toggle(this.table.editable);
  }

  private draw(scroll = 0) {
    const { table } = this;
    if (!table) return;
    this.top.querySelector("button")?.toggle(table.editable);
    this.drawTypes(table);
    this.rows = null;
    this.list.empty();
    const rows = findRows(table, this.type, this.search);
    this.count.setText(plural(rows.length, "item"));
    if (!rows.length) {
      this.list.createDiv({ cls: "botre-database-empty", text: "Nothing found" });
      return;
    }
    const names = shownColumns(table, this.type);
    const el = this.list.createEl("table");
    const head = el.createEl("thead").createEl("tr");
    for (const name of names) this.drawHeading(head, name);
    if (table.logged) {
      this.drawHeading(head, TIMES, true);
      this.drawHeading(head, LOGGED, true);
      head.createEl("th");
    }
    const letters = [...columnWidths(table, this.type, names), ...(table.logged ? [8, 14, 5] : [])];
    const sum = letters.reduce((a, b) => a + b, 0);
    [...head.children].forEach((th, i) => {
      if (th instanceof HTMLElement) th.style.width = `${(100 * letters[i]) / sum}%`;
    });
    el.style.minWidth = `${sum * 0.6}ch`;
    const title = names.indexOf(titleOf(table));
    this.rows = new RowList(this.list, el, {
      groups: arrange(table, rows, this.sort),
      cells: letters.length,
      template: this.rowTemplate(letters.length, title, table.logged),
      fill: (tr, row) => {
        names.forEach((name, i) => {
          const text = name === DETAILS ? describeRow(table, row) : String(row.values[name] ?? "");
          if (text) tr.children[i].textContent = text;
        });
        if (!table.logged) return;
        if (row.log.length > 1) tr.children[names.length].textContent = `${row.log.length}×`;
        tr.children[names.length + 1].textContent = row.log.join(", ");
      },
    });
    this.list.scrollTop = scroll;
    this.rows.update();
  }

  private rowTemplate(cells: number, title: number, logged: boolean) {
    const tr = createEl("tr", "botre-database-row");
    for (let i = 0; i < cells; i++) tr.createEl("td", i === title ? "botre-database-title" : "");
    if (logged) {
      const cell = tr.lastElementChild as HTMLElement;
      setIcon(
        cell.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Log today" } }),
        "plus",
      );
    }
    return tr;
  }

  private drawTypes(table: Table) {
    if (this.drawnTypes?.table === table && this.drawnTypes.type === this.type) return;
    this.drawnTypes = { table, type: this.type };
    this.types.empty();
    const types = countTypes(table);
    this.types.toggle(types.length > 0);
    for (const [type, count] of [["", table.rows.length] as const, ...types]) {
      const chip = this.types.createEl("button", { attr: { "aria-pressed": String(type === this.type) } });
      chip.createSpan({ text: type ? label(type) : "All" });
      chip.createSpan({ cls: "botre-database-count", text: String(count) });
      chip.addEventListener("click", () => {
        this.type = type;
        if (this.sort && ![TIMES, LOGGED, ...shownColumns(table, type)].includes(this.sort.column))
          this.sort = null;
        this.draw();
        this.app.workspace.requestSaveLayout();
      });
    }
  }

  /** A click sorts, a second one turns it around, and a third goes back to the usual order. */
  private drawHeading(row: HTMLElement, name: string, downFirst = false) {
    const active = this.sort?.column === name ? this.sort : null;
    const th = row.createEl("th", {
      attr: { "aria-sort": active ? (active.down ? "descending" : "ascending") : "none" },
    });
    const button = th.createEl("button", { text: label(name) });
    if (active) setIcon(button.createSpan(), active.down ? "arrow-down" : "arrow-up");
    button.addEventListener("click", () => {
      if (!active) this.sort = { column: name, down: downFirst };
      else this.sort = active.down === downFirst ? { column: name, down: !downFirst } : null;
      this.draw();
      this.app.workspace.requestSaveLayout();
    });
  }

  private openMenu(event: MouseEvent) {
    const id = this.rows?.rowOf(event.target)?.id;
    if (!this.table?.logged || typeof id !== "number") return;
    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle("Log today")
        .setIcon("plus")
        .onClick(() => this.log(id, dateOf())),
    );
    menu.addItem((item) => item.setTitle("Log yesterday").onClick(() => this.log(id, dateOf(1))));
    menu.showAtMouseEvent(event);
  }

  openAdd() {
    if (this.table?.editable) new AddModal(this, this.table, this.type).open();
  }

  /** Changes the database, shows the result, and offers to take it back. */
  private change(message: string, run: (path: string) => () => void): boolean {
    const { path } = this;
    try {
      const undo = run(path);
      this.reload();
      const notice = new Notice(
        createFragment((f) => {
          f.appendText(`${message}. `);
          f.createEl("a", { text: "Undo" }).addEventListener("click", () => {
            notice.hide();
            try {
              undo();
            } catch (error) {
              new Notice(error instanceof Error ? error.message : String(error));
            }
            this.reload();
          });
        }),
        8000,
      );
      return true;
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error));
      return false;
    }
  }

  log(id: number, date: string): boolean {
    const { table } = this;
    if (!table) return false;
    const row = table.rows.find((r) => r.id === id);
    const title = String(row?.values[titleOf(table)] ?? "It");
    return this.change(`${title} logged for ${date}`, (path) => {
      addLog(path, table.name, id, date);
      return () => removeLog(path, table.name, id, date);
    });
  }

  add(values: Record<string, Value>, date: string | null) {
    const { table } = this;
    if (!table) return;
    this.change(`${values[titleOf(table)] ?? "Row"} added`, (path) => {
      const id = addRow(path, table.name, values, date);
      return () => removeRow(path, table.name, id);
    });
  }
}
