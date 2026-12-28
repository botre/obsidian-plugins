import {
  debounce,
  FileSystemAdapter,
  MarkdownView,
  Notice,
  Plugin,
  SuggestModal,
  type WorkspaceLeaf,
} from "obsidian";
import { replaceLine } from "./diff.ts";
import {
  afterDiscard,
  afterStage,
  afterUnstage,
  type Backup,
  Git,
  isDirty,
  isStaged,
  type Item,
  type Status,
} from "./git.ts";
import { CommitModal } from "./commit.ts";
import { LIST, ListView } from "./list.ts";
import type { ReviewComment } from "./comments.ts";
import { type Kind, noteName } from "./notes.ts";
import { comparePaths, isInside, listTree } from "./tree.ts";
import { ReviewView, VIEW } from "./view.ts";

/** One row of the review: a note, or all of Obsidian's settings together. */
export interface Entry {
  id: string;
  name: string;
  kind: Kind;
  items: Item[];
  settings: boolean;
  dirty: boolean;
  staged: boolean;
}

interface Undo {
  label: string;
  run: () => Promise<void> | void;
  /** How the changed entries looked before, to show them at once. */
  before?: Entry[];
}

export const SETTINGS = "Obsidian settings";
const ADDED = "botre-review-list-added";
// Obsidian rewrites these whenever a pane moves, so they would always be waiting for review.
const LAYOUT = ["workspace.json", "workspace-mobile.json"];

export default class ReviewPlugin extends Plugin {
  git: Git | null = null;

  private get repository() {
    if (!this.git) throw new Error("This vault has no Git repository");
    return this.git;
  }

  entries: Entry[] = [];
  status: Status | null = null;
  /** Comments last until they are cleared or Obsidian closes. They are never written to disk. */
  comments: ReviewComment[] = [];
  /** The note or folder that the shortcuts act on. */
  selected = "";
  foldedFolders = new Set<string>();
  busy = "";
  private opening = false;
  /** Whether the review was on screen when last checked. */
  private reviewing = false;
  private undos: Undo[] = [];
  /** Steps that were taken but have not reached Git yet. */
  pending = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private bar!: HTMLElement;

  onload() {
    this.bar = this.addStatusBarItem();
    this.bar.addClass("mod-clickable", "botre-review-status");
    this.bar.setAttribute("aria-label", "Review changed notes");
    this.bar.setAttribute("data-tooltip-position", "top");
    this.registerDomEvent(this.bar, "click", () => void this.openReview());
    this.bar.hide();
    this.registerView(VIEW, (leaf) => new ReviewView(leaf, this));
    this.registerView(LIST, (leaf) => new ListView(leaf, this));
    this.addCommand({ id: "open", name: "Open", callback: () => this.openReview() });
    this.addCommand({ id: "commit", name: "Commit", callback: () => this.commit() });
    this.addCommand({ id: "push", name: "Push", callback: () => this.push() });
    this.addCommand({
      id: "restore",
      name: "Restore a discarded note",
      callback: async () => {
        const backups = (await this.git?.discarded()) ?? [];
        if (backups.length) new RestoreModal(this, backups).open();
        else new Notice("There are no discarded notes to restore");
      },
    });
    this.app.workspace.onLayoutReady(() => this.start());
  }

  private async start() {
    const { adapter } = this.app.vault;
    if (adapter instanceof FileSystemAdapter) this.git = await Git.open(adapter.getBasePath());
    const later = debounce(() => void this.refresh(), 800, true);
    this.registerEvent(this.app.vault.on("create", later));
    this.registerEvent(this.app.vault.on("modify", later));
    this.registerEvent(this.app.vault.on("delete", later));
    this.registerEvent(this.app.vault.on("rename", later));
    // Another program, such as Lazygit, may have changed the repository.
    this.registerDomEvent(window, "focus", later);
    await this.refresh();

    const { workspace } = this.app;
    // Added once. Anyone who closes the list gets it back by opening the review.
    if (!this.app.loadLocalStorage(ADDED)) {
      await workspace.ensureSideLeaf(LIST, "left", { active: false, reveal: false });
      this.app.saveLocalStorage(ADDED, true);
    }
    // Going to the list in the sidebar opens the review itself.
    this.registerEvent(
      workspace.on("active-leaf-change", (leaf) => {
        if (leaf?.view.getViewType() === LIST && !this.opening) void this.openReview();
        this.leaveList();
      }),
    );
    this.registerEvent(workspace.on("layout-change", () => this.leaveList()));
    this.leaveList();
  }

  /** Goes back to the file explorer once the review is closed or behind another tab. */
  private leaveList() {
    if (this.opening) return;
    const before = this.reviewing;
    this.reviewing = Boolean(this.page);
    if (!before || this.reviewing) return;
    const { workspace } = this.app;
    const [files] = workspace.getLeavesOfType("file-explorer");
    const list = workspace.getLeavesOfType(LIST).find((leaf) => leaf.parent === files?.parent);
    // Someone who went to another sidebar tab, such as search, stays there.
    if (list && isInFront(list)) showTab(files);
  }

  private views() {
    return this.app.workspace
      .getLeavesOfType(VIEW)
      .flatMap((leaf) => (leaf.view instanceof ReviewView ? [leaf.view] : []));
  }

  /** The review itself, when it is on screen. */
  get page() {
    return this.views().find((view) => view.isShown());
  }

  get nodes() {
    return listTree(this.entries, this.foldedFolders);
  }

  entriesIn(id: string) {
    return this.entries.filter((e) => e.id === id || isInside(e.id, id));
  }

  toggleFolder(id: string) {
    if (!this.foldedFolders.delete(id)) this.foldedFolders.add(id);
    this.drawLists();
  }

  /** Stages everything in a folder, or unstages it when all of it is staged. */
  async toggleStaged(id: string) {
    if (!this.page) await this.openReview(id);
    this.page?.focus();
    await this.page?.toggleStaged(id);
  }

  drawLists() {
    for (const { view } of this.app.workspace.getLeavesOfType(LIST))
      if (view instanceof ListView) view.draw();
  }

  draw() {
    for (const view of this.views()) view.render();
    this.drawLists();
  }

  /** Shows the review with its list beside it, and goes to a note when given one. */
  async openReview(id?: string) {
    const { workspace } = this.app;
    this.opening = true;
    try {
      await workspace.ensureSideLeaf(LIST, "left", { active: false, reveal: true });
      await this.showPage();
    } finally {
      this.opening = false;
    }
    if (id) this.views()[0]?.select(id, true);
    await this.refresh();
  }

  private async showPage() {
    const { workspace } = this.app;
    const leaf = workspace.getLeavesOfType(VIEW)[0] ?? workspace.getLeaf("tab");
    if (leaf.view.getViewType() !== VIEW) await leaf.setViewState({ type: VIEW, active: true });
    await workspace.revealLeaf(leaf);
    workspace.setActiveLeaf(leaf, { focus: true });
  }

  /** Runs one Git task at a time, since two at once would lock each other out. */
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task);
    this.queue = result.catch(() => {});
    return result;
  }

  refresh() {
    return this.enqueue(() => this.reload()).catch((error) => console.error(error));
  }

  private async reload() {
    if (!this.git) {
      for (const view of this.views()) await view.update();
      return;
    }
    // With more steps waiting, this would show a state that is already out of date. The last one reloads.
    if (this.pending) return;
    const status = await this.git.status();
    if (this.pending) return;
    this.status = status;
    const config = `${this.app.vault.configDir}/`;
    const notes: Entry[] = [];
    const settings: Item[] = [];
    for (const item of this.status.items) {
      if (!item.path.startsWith(config)) notes.push(entry(item.path, noteName(item.path), [item], false));
      else if (isStaged(item) || !LAYOUT.includes(item.path.slice(config.length))) settings.push(item);
    }
    this.entries = notes.sort((a, b) => comparePaths(a.id, b.id));
    if (settings.length) this.entries.push(entry(SETTINGS, SETTINGS, settings, true));
    this.showStatus();
    for (const view of this.views()) await view.update();
    this.drawLists();
  }

  private showStatus() {
    const { ahead = 0 } = this.status ?? {};
    const review = this.entries.filter((e) => e.dirty).length;
    const staged = this.entries.filter((e) => e.staged).length;
    const parts = [
      review && `${review} to review`,
      staged && `${staged} staged`,
      ahead && `${ahead} to push`,
    ];
    this.bar.setText(this.busy || parts.filter(Boolean).join(" · ") || "Reviewed");
    this.bar.show();
  }

  /** Shows what a step will do before Git has done it, so that the screen does not wait. */
  private expect(entries: Entry[], change: (item: Item) => Item | null) {
    const next = new Map(entries.map((e) => [e.id, e.items.flatMap((item) => change(item) ?? [])]));
    this.entries = this.entries.flatMap((e) => {
      const items = next.get(e.id);
      if (!items) return [e];
      return items.length ? [entry(e.id, e.name, items, e.settings)] : [];
    });
    this.showStatus();
  }

  /** Does something to the repository, shows what went wrong if it fails, and then refreshes. */
  async act(task: () => Promise<Undo | void>): Promise<boolean> {
    this.pending++;
    return this.enqueue(async () => {
      let done = true;
      try {
        const undo = await task();
        if (undo) this.undos.push(undo);
      } catch (error) {
        done = false;
        console.error(error);
        new Notice(error instanceof Error ? error.message : String(error), 8000);
      }
      this.pending--;
      await this.reload().catch((error) => console.error(error));
      return done;
    });
  }

  /** Writes what is still being typed in open editors, so that Git sees it. */
  private async saveOpenNotes(paths: string[]) {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const { view } = leaf;
      if (view instanceof MarkdownView && view.file && paths.includes(view.file.path)) await view.save();
    }
  }

  /** Fails when the file on disk is not the one on screen, so no note is staged or discarded unseen. */
  private async checkSeen(entry: Entry, seen: Buffer | null | undefined) {
    if (entry.settings) return;
    await this.saveOpenNotes([entry.id]);
    const now = await this.repository.read(entry.id);
    if (seen === undefined || !(now && seen ? now.equals(seen) : now === seen))
      throw new Error(`${entry.name} changed just now. Look at it again first`);
  }

  /** Stages notes. `seen` gives what the screen shows of each. */
  stage(entries: Entry[], seen: (id: string) => Buffer | null | undefined) {
    this.expect(entries, afterStage);
    return this.act(async () => {
      for (const entry of entries) await this.checkSeen(entry, seen(entry.id));
      const paths = entries.flatMap((entry) => entry.items.filter(isDirty).map((item) => item.path));
      const run = await this.repository.stage(paths);
      return { label: `Unstaged ${nameOf(entries)}`, run, before: entries };
    });
  }

  unstage(entries: Entry[]) {
    this.expect(entries, afterUnstage);
    return this.act(async () => {
      const paths = entries.flatMap((entry) => entry.items.filter(isStaged).map((item) => item.path));
      const run = await this.repository.unstage(paths);
      return { label: `Staged ${nameOf(entries)} again`, run, before: entries };
    });
  }

  discard(entry: Entry, seen: Buffer | null) {
    if (entry.settings) return Promise.resolve(false);
    this.expect([entry], afterDiscard);
    return this.act(async () => {
      await this.checkSeen(entry, seen);
      const run = await this.repository.discard(entry.items[0]);
      this.offerUndo(`Changes to ${entry.name} discarded`);
      return { label: `Changes to ${entry.name} are back`, run };
    });
  }

  private offerUndo(message: string) {
    const notice = new Notice(
      createFragment((f) => {
        f.appendText(`${message}. `);
        f.createEl("a", { text: "Undo" }).addEventListener("click", () => {
          notice.hide();
          this.page?.focus();
          void this.undo();
        });
      }),
      8000,
    );
  }

  /** Replaces one line of a note, unless the note changed since it was shown. */
  editLine(path: string, line: number, before: string, after: string) {
    return this.act(async () => {
      const file = this.app.vault.getFileByPath(path);
      if (!file) throw new Error("Obsidian cannot edit this file");
      await this.saveOpenNotes([path]);
      let [old, fresh] = ["", ""];
      await this.app.vault.process(file, (data) => {
        const result = replaceLine(data, line, before, after);
        if (result === null) throw new Error(`${noteName(path)} changed just now. Look at it again first`);
        [old, fresh] = [data, result];
        return fresh;
      });
      const run = async () => {
        await this.app.vault.process(file, (data) => {
          if (data !== fresh) throw new Error(`${noteName(path)} changed since, so the edit stays`);
          return old;
        });
      };
      return { label: `Edit to ${noteName(path)} undone`, run };
    });
  }

  changeComments(label: string, comments: ReviewComment[]) {
    const before = this.comments;
    this.comments = comments;
    this.undos.push({ label, run: () => void (this.comments = before) });
  }

  undo() {
    const before = this.pending ? null : this.undos.at(-1)?.before;
    if (before) {
      const old = new Map(before.map((e) => [e.id, e]));
      this.entries = this.entries.map((e) => old.get(e.id) ?? e);
      this.showStatus();
      this.draw();
    }
    return this.act(async () => {
      const undo = this.undos.pop();
      if (!undo) {
        new Notice("There is nothing to undo");
        return;
      }
      await undo.run();
      new Notice(undo.label);
    });
  }

  commit() {
    if (this.busy || !this.git) return;
    if (this.entries.some((e) => e.staged)) new CommitModal(this).open();
    else new Notice("Stage a note first");
  }

  async commitWith(message: string, push: boolean) {
    const done = await this.act(async () => {
      await this.repository.commit(message);
      // Earlier steps describe an index that no longer exists.
      this.undos = [];
      if (!push) new Notice("Committed");
    });
    if (done && push) await this.push();
  }

  async push() {
    if (this.busy || !this.git) return;
    // A commit made just before this may still be on its way.
    await this.queue;
    if (this.status && !this.status.hasRemote) return new Notice("This vault has no remote to push to");
    if (!this.status?.ahead) return new Notice("There is nothing to push");
    this.setBusy("Pushing…");
    // Stays up until Git is done, since a push can take a while and may start from the palette.
    const notice = new Notice("Pushing…", 0);
    await this.act(async () => {
      try {
        await this.repository.push();
        new Notice("Pushed");
      } finally {
        notice.hide();
        this.busy = "";
      }
    });
  }

  private setBusy(text: string) {
    this.busy = text;
    this.showStatus();
    this.draw();
  }

  restore(backup: Backup) {
    return this.act(async () => {
      await this.saveOpenNotes([backup.path]);
      await this.repository.restore(backup);
      new Notice(`${noteName(backup.path)} restored`);
    });
  }
}

/** The tabs of a sidebar. Obsidian has these, but leaves them out of its types. */
interface Tabs {
  children: WorkspaceLeaf[];
  currentTab: number;
  selectTab(leaf: WorkspaceLeaf): void;
}

function tabsOf(leaf: WorkspaceLeaf): Tabs | null {
  const tabs = leaf.parent as unknown as Partial<Tabs>;
  return Array.isArray(tabs.children) && typeof tabs.selectTab === "function" ? (tabs as Tabs) : null;
}

function isInFront(leaf: WorkspaceLeaf) {
  const tabs = tabsOf(leaf);
  return tabs?.children[tabs.currentTab] === leaf;
}

/** Unlike `revealLeaf`, this neither opens a closed sidebar nor takes the focus. */
const showTab = (leaf: WorkspaceLeaf) => tabsOf(leaf)?.selectTab(leaf);

const nameOf = (entries: Entry[]) => (entries.length === 1 ? entries[0].name : `${entries.length} notes`);

function entry(id: string, name: string, items: Item[], settings: boolean): Entry {
  const [{ head, y, x }] = items;
  const gone = y === "D" || (x === "D" && y === ".");
  const kind = settings ? "M" : gone ? "D" : head ? "M" : "A";
  return { id, name, kind, items, settings, dirty: items.some(isDirty), staged: items.some(isStaged) };
}

class RestoreModal extends SuggestModal<Backup> {
  private plugin: ReviewPlugin;
  private backups: Backup[];

  constructor(plugin: ReviewPlugin, backups: Backup[]) {
    super(plugin.app);
    this.plugin = plugin;
    this.backups = backups;
    this.setPlaceholder("Restore a discarded note");
  }

  getSuggestions(query: string) {
    return this.backups.filter((b) => b.path.toLowerCase().includes(query.toLowerCase()));
  }

  renderSuggestion(backup: Backup, el: HTMLElement) {
    el.createDiv({ text: backup.path });
    el.createEl("small", { text: `Discarded ${backup.time.toLocaleString()}` });
  }

  onChooseSuggestion(backup: Backup) {
    void this.plugin.restore(backup);
  }
}
