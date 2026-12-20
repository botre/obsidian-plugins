import { ItemView, Notice, setIcon, type WorkspaceLeaf } from "obsidian";
import type ReviewPlugin from "./main.ts";
import { commentsToText } from "./comments.ts";
import { noteName } from "./notes.ts";
import { button, heading } from "./ui.ts";

export const LIST = "botre-review-list";

/** The changed notes and the review comments, in the sidebar beside the file explorer. */
export class ListView extends ItemView {
  private plugin: ReviewPlugin;
  private drawn = "";
  private selected = "";
  private tree!: HTMLElement;
  /** Below the tree, so that they stay in sight however many notes changed. */
  private comments!: HTMLElement;
  private rows = new Map<string, HTMLElement>();

  constructor(leaf: WorkspaceLeaf, plugin: ReviewPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.navigation = false;
  }

  getViewType() {
    return LIST;
  }

  getDisplayText() {
    return "Review";
  }

  getIcon() {
    return "git-compare";
  }

  async onOpen() {
    this.contentEl.empty();
    this.contentEl.addClass("botre-review-side");
    this.tree = this.contentEl.createDiv("botre-review-tree");
    this.comments = this.contentEl.createDiv("botre-review-comments");
    this.registerDomEvent(this.contentEl, "keydown", (event) => this.plugin.page?.onKey(event));
    this.drawn = "";
    this.draw();
  }

  draw() {
    if (!this.tree) return;
    const { entries, comments, selected, nodes, foldedFolders } = this.plugin;
    // Drawing again between pressing and releasing the mouse would lose the click, so only do it on a change.
    const key = JSON.stringify([entries.map((e) => [e.id, e.kind, e.dirty]), comments, [...foldedFolders]]);
    if (key === this.drawn) {
      if (selected !== this.selected) this.mark(selected);
      return;
    }
    this.drawn = key;
    this.rows.clear();
    const focused = this.contentEl.contains(document.activeElement);
    const root = this.tree;
    const scroll = root.scrollTop;
    root.empty();
    heading(root, "Changed notes", entries.length);
    if (!entries.length) root.createDiv({ cls: "botre-review-hint", text: "Nothing to review" });
    for (const { id, name, depth, isFolder } of nodes) {
      const inside = this.plugin.entriesIn(id);
      const waiting = inside.filter((e) => e.dirty).length;
      const line = root.createDiv("botre-review-node");
      const row = line.createEl("button", "botre-review-item");
      this.rows.set(id, row);
      row.setCssProps({ "--depth": String(depth) });
      row.toggleClass("is-seen", !waiting);
      row.addEventListener("click", () => void this.plugin.openReview(id));
      if (isFolder) {
        const folded = foldedFolders.has(id);
        row.setAttribute("aria-expanded", String(!folded));
        const arrow = row.createSpan({ cls: "botre-review-arrow" });
        setIcon(arrow, folded ? "chevron-right" : "chevron-down");
        arrow.addEventListener("click", (event) => {
          event.stopPropagation();
          this.plugin.toggleFolder(id);
        });
      } else {
        const [{ kind }] = inside;
        row.createSpan({ cls: `botre-review-kind is-${kind}`, text: kind });
      }
      row.createSpan({ cls: "botre-review-name", text: name });
      if (!waiting) setIcon(row.createSpan({ attr: { "aria-label": "Staged" } }), "check");
      else if (isFolder) row.createSpan({ cls: "botre-review-hint", text: String(waiting) });
      if (isFolder)
        button(
          line,
          waiting ? "Stage all" : "Unstage all",
          () => this.plugin.toggleStaged(id),
          "",
          "botre-review-all",
        );
    }
    this.drawComments();
    root.scrollTop = scroll;
    this.mark(selected);
    // The row that had the focus is gone, and the shortcuts with it.
    if (focused) this.plugin.page?.focus();
  }

  private drawComments() {
    const { comments } = this.plugin;
    const root = this.comments;
    const scroll = root.scrollTop;
    root.empty();
    heading(root, "Review comments", comments.length);
    if (!comments.length)
      root.createDiv({
        cls: "botre-review-hint",
        text: "Hover a line and press +, or drag the + over more lines",
      });
    else {
      for (const comment of comments) {
        const row = root.createEl("button", { cls: "botre-review-item is-comment" });
        row.createDiv({ cls: "botre-review-name", text: noteName(comment.path) });
        row.createDiv({ cls: "botre-review-name botre-review-hint", text: comment.text });
        row.addEventListener("click", () => void this.plugin.openReview(comment.path));
      }
      const actions = root.createDiv("botre-review-actions");
      button(actions, "Copy all", async () => {
        await navigator.clipboard.writeText(commentsToText(this.plugin.comments));
        new Notice("Review comments copied");
      });
      button(actions, "Clear", () => {
        this.plugin.changeComments("Review comments are back", []);
        this.plugin.draw();
      });
    }
    root.scrollTop = scroll;
  }

  private mark(id: string) {
    this.rows.get(this.selected)?.removeAttribute("aria-current");
    this.selected = id;
    const row = this.rows.get(id);
    row?.setAttribute("aria-current", "true");
    row?.scrollIntoView({ block: "nearest" });
  }
}
