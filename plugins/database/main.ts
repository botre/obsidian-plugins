import { debounce, FileSystemAdapter, Notice, Plugin, TFile } from "obsidian";
import { copyOf, isBehind, rebuild, writeCopy } from "./copy.ts";
import { DatabaseView, VIEW } from "./view.ts";

export default class DatabasePlugin extends Plugin {
  /** One copy at a time, since two could finish in the wrong order. */
  private queue: Promise<unknown> = Promise.resolve();
  private changed = new Set<string>();

  onload() {
    this.registerView(VIEW, (leaf) => new DatabaseView(leaf));
    this.registerExtensions(["db"], VIEW);
    this.addRibbonIcon("database", "Open database", () => void this.open());
    this.addCommand({ id: "open", name: "Open", callback: () => this.open() });
    this.addCommand({
      id: "add",
      name: "Add an item",
      callback: async () => (await this.open())?.openAdd(),
    });
    this.addCommand({
      id: "rebuild",
      name: "Rebuild from the text copy",
      callback: () => this.rebuild(),
    });
    const copy = debounce(() => this.copyChanged(), 1000, true);
    const note = (path: string) => {
      this.changed.add(path);
      copy();
    };
    this.app.workspace.onLayoutReady(() => {
      this.registerEvent(
        this.app.vault.on("modify", (file) => {
          if (file instanceof TFile && file.extension === "db") note(file.path);
        }),
      );
      // Another program may have changed it while Obsidian was closed.
      for (const file of this.databases()) if (isBehind(this.fullPath(file.path))) note(file.path);
    });
  }

  private databases() {
    return this.app.vault
      .getFiles()
      .filter((file) => file.extension === "db")
      .sort((a, b) => a.path.split("/").length - b.path.split("/").length || a.path.localeCompare(b.path));
  }

  private fullPath(path: string) {
    const { adapter } = this.app.vault;
    if (!(adapter instanceof FileSystemAdapter)) throw new Error("This vault is not a folder on disk");
    return adapter.getFullPath(path);
  }

  private copyChanged() {
    const paths = [...this.changed];
    this.changed.clear();
    this.queue = this.queue.then(async () => {
      for (const path of paths)
        await writeCopy(this.fullPath(path)).catch((error) => {
          console.error(error);
          new Notice(`${copyOf(path)} was not updated. ${error instanceof Error ? error.message : ""}`);
        });
    });
  }

  /** Opens the database nearest the top of the vault, or goes to it when it is open. */
  private async open() {
    const { workspace } = this.app;
    const [file] = this.databases();
    if (!file) {
      new Notice("There is no database in this vault");
      return null;
    }
    const leaf = workspace.getLeavesOfType(VIEW)[0] ?? workspace.getLeaf("tab");
    if (leaf.view.getViewType() !== VIEW) await leaf.openFile(file);
    await workspace.revealLeaf(leaf);
    workspace.setActiveLeaf(leaf, { focus: true });
    return leaf.view instanceof DatabaseView ? leaf.view : null;
  }

  private async rebuild() {
    const { adapter } = this.app.vault;
    const { files } = await adapter.list("/");
    const missing = files.filter(
      (path) => path.endsWith(".sql") && !files.includes(path.replace(/\.sql$/, ".db")),
    );
    if (!missing.length) return void new Notice("Every database is already there");
    for (const path of missing) {
      const name = path.replace(/\.sql$/, ".db");
      try {
        await rebuild(this.fullPath(name));
        new Notice(`${name} rebuilt`);
      } catch (error) {
        new Notice(`${name} was not rebuilt. ${error instanceof Error ? error.message : ""}`);
      }
    }
  }
}
