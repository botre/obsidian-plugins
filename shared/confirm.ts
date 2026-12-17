import { type App, Modal } from "obsidian";

interface Options {
  title: string;
  text: string;
  action: string;
  /** Shown under the text, one per line. */
  items?: string[];
  danger?: boolean;
}

/** Asks before a step that changes many files, and resolves to whether to go ahead. */
export function confirm(app: App, options: Options) {
  return new Promise<boolean>((resolve) => new ConfirmModal(app, options, resolve).open());
}

class ConfirmModal extends Modal {
  private answered = false;

  constructor(
    app: App,
    private options: Options,
    private resolve: (yes: boolean) => void,
  ) {
    super(app);
  }

  onOpen() {
    const { title, text, action, items, danger } = this.options;
    this.setTitle(title);
    this.contentEl.createEl("p", { text });
    if (items?.length) {
      const list = this.contentEl.createEl("ul");
      for (const item of items) list.createEl("li", { text: item });
    }
    const buttons = this.contentEl.createDiv("modal-button-container");
    const go = buttons.createEl("button", { cls: danger ? "mod-warning" : "mod-cta", text: action });
    go.addEventListener("click", () => this.answer(true));
    buttons.createEl("button", { text: "Cancel" }).addEventListener("click", () => this.close());
    go.focus();
  }

  private answer(yes: boolean) {
    this.answered = true;
    this.resolve(yes);
    this.close();
  }

  onClose() {
    if (!this.answered) this.resolve(false);
    this.contentEl.empty();
  }
}
