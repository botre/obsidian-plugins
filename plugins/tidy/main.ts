import { MarkdownView, Notice, Plugin, TFile, TFolder, type TAbstractFile } from "obsidian";
import { confirm } from "../../shared/confirm";
import { plural } from "../../shared/plural";
import { emptyFolders, isEmpty } from "./empty";

export default class TidyPlugin extends Plugin {
  onload() {
    this.addCommand({
      id: "delete-empty",
      name: "Delete empty notes and folders",
      callback: () => this.deleteEmpty(),
    });
  }

  private async deleteEmpty() {
    const { vault, workspace } = this.app;
    // A note being written in stays, such as today's daily note before anything is in it.
    const open = new Set<string>();
    for (const leaf of workspace.getLeavesOfType("markdown"))
      if (leaf.view instanceof MarkdownView && leaf.view.file) open.add(leaf.view.file.path);

    // A blank note is almost always small, so notes over 4 KB are not read.
    const small = vault.getMarkdownFiles().filter((f) => f.stat.size <= MAX_BLANK && !open.has(f.path));
    const texts = await Promise.all(small.map((f) => (f.stat.size ? vault.cachedRead(f) : "")));
    const notes = small.filter((_, i) => isEmpty(texts[i]));

    const gone = new Set(notes.map((n) => n.path));
    const all = vault.getAllLoadedFiles();
    const files = all.filter((f) => f instanceof TFile && !gone.has(f.path)).map((f) => f.path);
    const folders: TFolder[] = [];
    for (const path of emptyFolders(
      all.filter((f) => f instanceof TFolder).map((f) => f.path),
      files,
    )) {
      const folder = vault.getFolderByPath(path);
      // Obsidian does not list hidden files, such as .gitkeep, so ask the disk too.
      if (folder && !(await this.hasFiles(path, gone))) folders.push(folder);
    }

    const targets: TAbstractFile[] = [...notes, ...folders];
    if (!targets.length) return new Notice("There are no empty notes or folders");
    const summary = [
      ...(notes.length ? [plural(notes.length, "note")] : []),
      ...(folders.length ? [plural(folders.length, "folder")] : []),
    ].join(" and ");
    const yes = await confirm(this.app, {
      title: "Delete empty notes and folders",
      text: `${summary} will go to the trash.`,
      items: [...notes.map((n) => n.path), ...folders.map((f) => `${f.path}/`)],
      action: "Delete",
      danger: true,
    });
    if (!yes) return;

    let failed = 0;
    for (const target of targets)
      await this.app.fileManager.trashFile(target).catch((error) => {
        console.error(target.path, error);
        failed++;
      });
    new Notice(failed ? `Deleted ${summary}, except ${failed} that failed` : `Deleted ${summary}`);
  }

  /** Whether a folder holds a file on disk that is not about to be deleted. */
  private async hasFiles(path: string, gone: Set<string>): Promise<boolean> {
    const { files, folders } = await this.app.vault.adapter.list(path);
    if (files.some((file) => !gone.has(file))) return true;
    for (const folder of folders) if (await this.hasFiles(folder, gone)) return true;
    return false;
  }
}

const MAX_BLANK = 4096;
