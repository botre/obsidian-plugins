import { MarkdownView, Notice, Plugin } from "obsidian";
import { lazyEngine, hasMethods } from "../../shared/engine";
import type * as Engine from "./engine";

declare module "obsidian" {
  interface App {
    commands: {
      commands: Record<string, { checkCallback(checking: boolean): boolean | void }>;
      executeCommandById(id: string): void;
    };
  }
}
declare global {
  interface Window {
    CodeMirrorAdapter?: { commands?: Record<string, unknown> };
  }
}

export default class FormatterPlugin extends Plugin {
  private engine = lazyEngine(this, (value): value is typeof Engine => hasMethods(value, "format"));

  onload() {
    this.app.workspace.onLayoutReady(() => this.hook());
  }

  private hook() {
    const { commands } = this.app;
    const save = commands?.commands?.["editor:save-file"];
    if (typeof save?.checkCallback !== "function") return;
    const original = save.checkCallback;
    save.checkCallback = (checking) => {
      if (checking || !original(true)) return original(checking);
      void this.format().finally(() => original(false));
      return true;
    };
    this.register(() => (save.checkCallback = original));

    // Vim's :w runs this instead of Obsidian's command.
    const vim = window.CodeMirrorAdapter?.commands;
    if (!vim) return;
    const previous = vim.save;
    vim.save = () => commands.executeCommandById("editor:save-file");
    this.register(() => {
      if (previous) vim.save = previous;
      else delete vim.save;
    });
  }

  private async format() {
    const editor = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
    if (!editor) return;
    const before = editor.getValue();
    try {
      const { formatted, cursorOffset } = await (
        await this.engine()
      ).format(before, editor.posToOffset(editor.getCursor()));
      // The note may have changed while Prettier was working.
      if (formatted === before || editor.getValue() !== before) return;
      let start = 0;
      while (start < before.length && before[start] === formatted[start]) start++;
      let end = 0;
      const room = Math.min(before.length, formatted.length) - start;
      while (end < room && before[before.length - 1 - end] === formatted[formatted.length - 1 - end]) end++;
      editor.transaction({
        changes: [
          {
            from: editor.offsetToPos(start),
            to: editor.offsetToPos(before.length - end),
            text: formatted.slice(start, formatted.length - end),
          },
        ],
      });
      editor.setCursor(editor.offsetToPos(cursorOffset));
    } catch (error) {
      console.error(error);
      new Notice("This note could not be formatted");
    }
  }
}
