import { AbstractInputSuggest, type App, Modal, Notice, Setting } from "obsidian";
import type { Row, Table, Value } from "./db.ts";
import {
  DATE,
  fold,
  countTypes,
  dateOf,
  findSame,
  isDate,
  parseValue,
  titleOf,
  TYPE,
  usedColumns,
  label,
} from "./rows.ts";
import type { DatabaseView } from "./view.ts";

const DATE_HELP = "Write the date as 2026-12-28, or only the year";

/** Asks for a new row. When it is already there, offers to log it again instead. */
export class AddModal extends Modal {
  private typed: Record<string, string> = {};
  private date: string;
  private fields!: HTMLElement;
  private answer!: HTMLElement;

  constructor(
    private view: DatabaseView,
    private table: Table,
    type: string,
  ) {
    super(view.app);
    this.typed[TYPE] = type || (table.columns.find((c) => c.name === TYPE)?.choices?.[0] ?? "");
    this.date = table.logged ? dateOf() : "";
    if (table.columns.some((c) => c.name === DATE)) this.typed[DATE] = dateOf();
  }

  onOpen() {
    this.setTitle(`Add to ${label(this.table.name).toLowerCase()}`);
    const form = this.contentEl.createEl("form");
    if (this.table.columns.some((c) => c.name === TYPE)) this.field(form, TYPE);
    this.fields = form.createDiv();
    this.answer = form.createDiv("botre-database-answer");
    const buttons = form.createDiv("modal-button-container");
    buttons.createEl("button", { cls: "mod-cta", text: "Add", attr: { type: "submit" } });
    buttons
      .createEl("button", { text: "Cancel", attr: { type: "button" } })
      .addEventListener("click", () => this.close());
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.submit(false);
    });
    this.drawFields();
    const first = this.typed[TYPE] ? this.fields : form;
    first.querySelector("input")?.focus();
  }

  onClose() {
    this.contentEl.empty();
  }

  private drawFields() {
    this.fields.empty();
    const type = this.typed[TYPE] ?? "";
    const known = countTypes(this.table).find(([name]) => name.toLowerCase() === type.toLowerCase())?.[0];
    const used = usedColumns(this.table, known ?? "");
    const needed = this.table.columns.filter((c) => c.required).map((c) => c.name);
    const empty = !this.table.rows.length;
    const names = empty ? this.table.columns.map((c) => c.name) : [...new Set([...used, ...needed])];
    for (const name of names) if (name !== TYPE) this.field(this.fields, name);
    if (this.table.logged)
      new Setting(this.fields)
        .setName("Logged on")
        .setDesc("A date or a year. Leave it empty to log it later.")
        .addText((text) => text.setValue(this.date).onChange((value) => (this.date = value.trim())));
  }

  private field(parent: HTMLElement, name: string) {
    const setting = new Setting(parent).setName(label(name));
    const choices = this.table.columns.find((c) => c.name === name)?.choices;
    if (choices) return this.choose(setting, name, choices);
    setting.addText((text) => {
      text.setValue(this.typed[name] ?? "").onChange((value) => this.type(name, value));
      if (name === titleOf(this.table)) return;
      new ValueSuggest(
        this.app,
        text.inputEl,
        () => this.known(name),
        (value) => {
          text.setValue(value);
          this.type(name, value);
        },
      );
    });
  }

  private type(name: string, value: string) {
    this.typed[name] = value;
    this.answer.empty();
    // At once, since a form that changes when the field loses focus moves the button away from the click.
    if (name === TYPE) this.drawFields();
  }

  /** Shows the few values a column takes as buttons. */
  private choose(setting: Setting, name: string, choices: string[]) {
    const row = setting.controlEl.createDiv("botre-database-types");
    const draw = () => {
      row.empty();
      for (const choice of choices) {
        const pressed = this.typed[name] === choice;
        const chip = row.createEl("button", {
          text: label(choice),
          attr: { type: "button", "aria-pressed": String(pressed) },
        });
        chip.addEventListener("click", () => {
          this.type(name, choice);
          draw();
          row.findAll("button")[choices.indexOf(choice)]?.focus();
        });
      }
    };
    draw();
  }

  /** What the column already holds, so that names stay spelled one way. */
  private known(name: string): string[] {
    const type = this.typed[TYPE];
    const own = (rows: Row[]) =>
      rows.map(({ values }) => values[name]).filter((value) => typeof value === "string");
    const same = own(this.table.rows.filter(({ values }) => name === TYPE || values[TYPE] === type));
    // A type without any rows yet, such as a first part sell, borrows from the others.
    return [...new Set(same.length ? same : own(this.table.rows))].sort();
  }

  private submit(anyway: boolean) {
    try {
      const shown = new Set(this.contentEl.findAll(".setting-item-name").map((el) => el.getText()));
      const values: Record<string, Value> = {};
      for (const { name, number, required, choices } of this.table.columns) {
        // A field that went away with a change of type no longer counts.
        values[name] = shown.has(label(name)) ? parseValue(this.typed[name] ?? "", number) : null;
        const value = values[name];
        if (choices && typeof value === "string") {
          const choice = choices.find((c) => c.toLowerCase() === value.toLowerCase());
          if (!choice) throw new Error(`${label(name)} must be one of: ${choices.join(", ")}`);
          values[name] = choice;
        }
        if (name === DATE && typeof value === "string" && !isDate(value)) throw new Error(DATE_HELP);
        if (required && values[name] === null) throw new Error(`${label(name)} is missing`);
      }
      if (values[titleOf(this.table)] === null) throw new Error(`${label(titleOf(this.table))} is missing`);
      if (this.date && !isDate(this.date)) throw new Error(DATE_HELP);
      const same = anyway ? undefined : findSame(this.table, values);
      if (same) return this.offer(same.id, same.log[0]);
      this.view.add(values, this.date || null);
      this.close();
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error));
    }
  }

  private offer(id: number | null, last: string | undefined) {
    this.answer.empty();
    this.answer.createSpan({
      text: `This is already here${last ? `, last logged ${last}` : ""}.`,
    });
    const button = (text: string, run: () => void) =>
      this.answer.createEl("button", { text, attr: { type: "button" } }).addEventListener("click", run);
    if (this.table.logged && id !== null && this.date)
      button("Log it again", () => {
        if (!isDate(this.date)) return void new Notice(DATE_HELP);
        if (this.view.log(id, this.date)) this.close();
      });
    button("Add it anyway", () => this.submit(true));
  }
}

/** Obsidian's own list of suggestions, since the one of the browser ignores the theme. */
class ValueSuggest extends AbstractInputSuggest<string> {
  constructor(
    app: App,
    input: HTMLInputElement,
    private values: () => string[],
    private choose: (value: string) => void,
  ) {
    super(app, input);
  }

  getSuggestions(query: string) {
    const text = fold(query.trim());
    const found = this.values().filter((value) => fold(value).includes(text));
    // Once it is typed in full, Enter should add the row and not pick from a list.
    if (found.some((value) => fold(value) === text)) return [];
    return found.sort((a, b) => Number(fold(b).startsWith(text)) - Number(fold(a).startsWith(text)));
  }

  renderSuggestion(value: string, el: HTMLElement) {
    el.setText(value);
  }

  selectSuggestion(value: string) {
    this.choose(value);
    this.close();
  }
}
