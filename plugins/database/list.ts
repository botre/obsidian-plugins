import type { Row } from "./db.ts";
import type { Group } from "./rows.ts";

/** Rows kept ready above and below the ones on screen. */
const SPARE = 20;

interface Options {
  groups: Group[];
  /** The number of columns. */
  cells: number;
  /** An empty row to copy, which is much faster than building each one. */
  template: HTMLElement;
  fill: (tr: HTMLElement, row: Row) => void;
}

/** Draws only the rows on screen, so that the length of the table does not matter. Every row is equally high. */
export class RowList {
  private items: (Row | Group)[];
  private body: HTMLElement;
  private above: HTMLElement;
  private below: HTMLElement;
  private from = 0;
  private to = 0;
  private height = 0;

  constructor(
    private scroller: HTMLElement,
    table: HTMLElement,
    private options: Options,
  ) {
    this.items = options.groups.flatMap((group) => (group.name ? [group, ...group.rows] : group.rows));
    // Outside the rows, where their height cannot be mistaken for that of a row.
    this.above = table.createEl("tbody").createEl("tr").createEl("td");
    this.body = table.createEl("tbody");
    this.below = table.createEl("tbody").createEl("tr").createEl("td");
    for (const cell of [this.above, this.below]) {
      cell.addClass("botre-database-space");
      cell.setAttribute("colspan", String(options.cells));
    }
    this.fill(0, SPARE * 2);
    this.measure();
  }

  /** Finds the row that an element is in. */
  rowOf(target: EventTarget | null): Row | null {
    const tr = target instanceof Element ? target.closest<HTMLElement>("tr[data-index]") : null;
    const item = tr && this.body.contains(tr) ? this.items[Number(tr.dataset.index)] : undefined;
    return item && !("rows" in item) ? item : null;
  }

  /** Takes the height of a row again, since it follows the text size. */
  measure() {
    const rows = this.body.children;
    if (rows.length) this.height = this.body.getBoundingClientRect().height / rows.length;
    this.space();
    this.update();
  }

  /** Draws the rows that scrolled into view, if there are any. */
  update() {
    if (!this.height) return;
    const { scrollTop, clientHeight } = this.scroller;
    const last = Math.max(0, this.items.length - 1);
    const first = Math.min(last, Math.max(0, Math.floor(scrollTop / this.height) - 1));
    const end = Math.min(this.items.length, Math.ceil((scrollTop + clientHeight) / this.height) + 1);
    if (first >= this.from && end <= this.to) return;
    this.fill(Math.max(0, first - SPARE), Math.min(this.items.length, end + SPARE));
    this.space();
  }

  private space() {
    this.above.style.height = `${this.from * this.height}px`;
    this.below.style.height = `${(this.items.length - this.to) * this.height}px`;
  }

  private fill(from: number, to: number) {
    this.from = from;
    this.to = Math.min(to, this.items.length);
    const rows: HTMLElement[] = [];
    for (let i = this.from; i < this.to; i++) {
      const item = this.items[i];
      if ("rows" in item) {
        rows.push(this.heading(item));
        continue;
      }
      const tr = this.options.template.cloneNode(true) as HTMLElement;
      tr.dataset.index = String(i);
      this.options.fill(tr, item);
      rows.push(tr);
    }
    this.body.replaceChildren(...rows);
  }

  private heading(group: Group) {
    const tr = createEl("tr", "botre-database-group");
    const th = tr.createEl("th", { attr: { colspan: String(this.options.cells) } });
    th.createSpan({ text: group.name });
    th.createSpan({ cls: "botre-database-count", text: String(group.rows.length) });
    return tr;
  }
}
