import { Modal } from "obsidian";
import type ReviewPlugin from "./main.ts";
import { plural } from "../../shared/plural.ts";
import { suggestMessage } from "./notes.ts";

export class CommitModal extends Modal {
  private plugin: ReviewPlugin;
  private message = "";
  private suggested = "";

  constructor(plugin: ReviewPlugin) {
    super(plugin.app);
    this.plugin = plugin;
  }

  onOpen() {
    this.modalEl.addClass("botre-review-commit");
    this.render();
  }

  private render() {
    const { entries, status } = this.plugin;
    const staged = entries.filter((e) => e.staged);
    if (!staged.length) return this.close();
    const suggestion = suggestMessage(
      staged.filter((e) => !e.settings).map((e) => ({ path: e.id, kind: e.kind })),
    );
    if (this.message === this.suggested) this.message = suggestion;
    this.suggested = suggestion;

    this.setTitle(`Commit ${plural(staged.length, "note")}`);
    this.contentEl.empty();
    const input = this.contentEl.createEl("input", {
      type: "text",
      value: this.message,
      attr: { "aria-label": "Commit message" },
    });
    const list = this.contentEl.createDiv("botre-review-staged");
    for (const entry of staged) {
      const row = list.createDiv("botre-review-item");
      row.createSpan({ cls: `botre-review-kind is-${entry.kind}`, text: entry.kind });
      row.createSpan({ cls: "botre-review-name", text: entry.name });
      const button = row.createEl("button", { cls: "botre-review-quiet", text: "Unstage" });
      button.addEventListener("click", async () => {
        await this.plugin.unstage([entry]);
        this.render();
      });
    }
    const left = entries.filter((e) => e.dirty).length;
    if (left)
      this.contentEl.createEl("p", {
        text: `${plural(left, "note")} still to review. Those changes stay out.`,
      });

    const submit = (push: boolean) => {
      if (!this.message.trim()) return input.focus();
      this.close();
      void this.plugin.commitWith(this.message.trim(), push);
    };
    const buttons = this.contentEl.createDiv("modal-button-container");
    const main = buttons.createEl("button", { cls: "mod-cta", text: "Commit" });
    main.addEventListener("click", () => submit(false));
    if (status?.hasRemote)
      buttons.createEl("button", { text: "Commit and push" }).addEventListener("click", () => submit(true));
    input.addEventListener("input", () => (this.message = input.value));
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      submit(false);
    });
    input.focus();
    input.select();
  }
}
