import { MarkdownView, Notice, Plugin, type TFile } from "obsidian";
import { confirm } from "../../shared/confirm";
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

  private formattingVault = false;

  onload() {
    this.app.workspace.onLayoutReady(() => this.hook());
    this.addCommand({
      id: "format",
      name: "Format",
      editorCheckCallback: (checking) => {
        if (!checking) void this.format();
        return true;
      },
    });
    this.addCommand({ id: "format-vault", name: "Format vault", callback: () => this.formatVault() });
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

  private async formatVault() {
    if (this.formattingVault) return new Notice("The vault is already being formatted");
    const files = this.app.vault.getMarkdownFiles();
    const yes = await confirm(this.app, {
      title: "Format vault",
      text: `Prettier will rewrite ${files.length} ${files.length === 1 ? "note" : "notes"}. A note that cannot be parsed is left as it was.`,
      action: "Format",
    });
    if (!yes) return;
    this.formattingVault = true;
    const progress = new Notice("Formatting the vault…", 0);
    try {
      const engine = await this.engine();
      // Write what is still being typed, so that it is formatted too and not overwritten.
      for (const leaf of this.app.workspace.getLeavesOfType("markdown"))
        if (leaf.view instanceof MarkdownView) await leaf.view.save();
      let changed = 0;
      const failed: TFile[] = [];
      let yielded = performance.now();
      for (const [i, file] of files.entries()) {
        // Lets Obsidian draw now and then, so that it does not freeze.
        if (performance.now() - yielded > 50) {
          progress.setMessage(`Formatting ${i + 1} of ${files.length}…`);
          await new Promise((resolve) => setTimeout(resolve));
          yielded = performance.now();
        }
        try {
          const before = await this.app.vault.cachedRead(file);
          const { formatted } = await engine.format(before, 0);
          if (formatted !== before) {
            // The note may have changed while Prettier was working.
            await this.app.vault.process(file, (now) => (now === before ? formatted : now));
            changed++;
          }
        } catch (error) {
          console.error(file.path, error);
          failed.push(file);
        }
      }
      const parts = [`Formatted ${changed} of ${files.length} notes`];
      if (failed.length) {
        const names = failed.slice(0, 5).map((f) => f.path);
        if (failed.length > 5) names.push(`and ${failed.length - 5} more, listed in the console`);
        parts.push(`${failed.length} could not be parsed: ${names.join(", ")}`);
      }
      new Notice(parts.join(". "), failed.length ? 0 : 5000);
    } catch (error) {
      console.error(error);
      new Notice("The vault could not be formatted");
    } finally {
      progress.hide();
      this.formattingVault = false;
    }
  }
}
