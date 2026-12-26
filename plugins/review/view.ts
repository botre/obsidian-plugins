import {
  ItemView,
  MarkdownRenderChild,
  MarkdownRenderer,
  Notice,
  setIcon,
  type WorkspaceLeaf,
} from "obsidian";
import {
  countWords,
  diffLines,
  diffWords,
  findGaps,
  followLines,
  type Gap,
  type Merged,
  replaceLine,
  type Row,
} from "./diff.ts";
import { isDirty, isStaged, type Item } from "./git.ts";
import type ReviewPlugin from "./main.ts";
import type { Entry } from "./main.ts";
import { findRow, lineCount, type ReviewComment, rowText } from "./comments.ts";
import { foldersOf, isFolder, isInside } from "./tree.ts";
import { plural } from "../../shared/plural.ts";
import { button } from "./ui.ts";

export const VIEW = "botre-review";
const MAX_ROWS = 3000;
const BLOCK_ROWS = 100;
const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;

interface Content {
  before: Buffer | null;
  after: Buffer | null;
}
/** What is being typed: a comment, or a new version of a line. */
type Input =
  | { kind: "comment"; path: string; quote: string | null; line: number; id: number | null; text: string }
  | { kind: "edit"; path: string; line: number; before: string; text: string };
interface Section {
  key: string;
  el: HTMLElement;
  blocks: Block[];
  preview?: MarkdownRenderChild;
}
/** Some lines of a note. They are drawn once they come near the screen, which keeps long reviews fast. */
interface Block {
  from: number;
  near: boolean;
  fill: () => void;
}

export class ReviewView extends ItemView {
  private plugin: ReviewPlugin;
  private contents = new Map<string, Content>();
  private sections = new Map<string, Section>();
  /** How each section looked before, since a step is often undone. */
  private previous = new Map<string, Section>();
  private rows = new WeakMap<Content, Row[]>();
  private previews = new Set<string>();
  /** Unchanged lines that were opened, by note, with the version of the note that the numbers are for. */
  private opened = new Map<string, { after: Buffer | null; lines: Set<number> }>();
  private folded = new Map<string, boolean>();
  private input: Input | null = null;
  private ready = false;
  /** Something changed while this tab was hidden. */
  private stale = false;
  private plus!: HTMLButtonElement;
  private blocks = new WeakMap<Element, Block>();
  private observer!: IntersectionObserver;
  private picking = false;
  /** The row that each drawn line shows. */
  private lineRows = new WeakMap<Element, number>();

  private top!: HTMLElement;
  private list!: HTMLElement;

  constructor(leaf: WorkspaceLeaf, plugin: ReviewPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType() {
    return VIEW;
  }

  getDisplayText() {
    return "Review";
  }

  getIcon() {
    return "git-compare";
  }

  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass("botre-review");
    root.tabIndex = -1;
    this.top = root.createDiv("botre-review-top");
    this.list = root.createDiv("botre-review-list");
    this.observer = new IntersectionObserver(
      (changes) => {
        for (const { target, isIntersecting } of changes) {
          const block = this.blocks.get(target);
          if (!block) continue;
          block.near = isIntersecting;
          if (isIntersecting) block.fill();
        }
      },
      { root: this.list, rootMargin: "1200px 0px" },
    );
    this.register(() => this.observer.disconnect());
    // One button that moves to the line under the mouse. One for each line would be slow to draw.
    this.plus = createEl("button", {
      cls: "botre-review-add",
      attr: { "aria-label": "Add a comment. Drag to select more lines" },
    });
    setIcon(this.plus, "plus");
    this.registerDomEvent(root, "keydown", (event) => this.onKey(event));
    // A click elsewhere keeps what was typed. It waits a moment, so the click still lands on its button.
    this.registerDomEvent(
      root,
      "click",
      (event) => {
        const { input } = this;
        if (
          !input ||
          this.picking ||
          (event.target instanceof Element && event.target.closest(".botre-review-input"))
        )
          return;
        this.input = null;
        setTimeout(() => this.saveInput(input));
      },
      { capture: true },
    );
    this.ready = true;
    void this.plugin.refresh();
  }

  setEphemeralState(state: unknown) {
    super.setEphemeralState(state);
    if (state && typeof state === "object" && "focus" in state && state.focus)
      this.contentEl.focus({ preventScroll: true });
  }

  private get selected() {
    return this.plugin.selected;
  }

  private set selected(id: string) {
    this.plugin.selected = id;
  }

  private get entry() {
    return this.plugin.entries.find((e) => e.id === this.selected);
  }

  focus() {
    this.contentEl.focus({ preventScroll: true });
  }

  isShown() {
    return this.contentEl.isShown();
  }

  onResize() {
    if (this.stale && this.isShown()) void this.plugin.refresh();
  }

  /** Reads the versions to compare: the staged one when there are newer edits, else the last commit. */
  async update() {
    if (!this.ready) return;
    this.stale = !this.isShown();
    if (this.stale) return;
    const { git, entries } = this.plugin;
    if (git) {
      const items = entries.filter((e) => !e.settings).map((e) => e.items[0]);
      const base = (item: Item) => (isDirty(item) ? item.index : item.head);
      const blobs = await git.objects([...new Set(items.flatMap((item) => base(item) ?? []))]);
      const next = new Map<string, Content>();
      for (const item of items) {
        const hash = base(item);
        const content = { before: hash ? blobs.get(hash)! : null, after: await git.read(item.path) };
        const old = this.contents.get(item.path);
        next.set(item.path, old && equal(old, content) ? old : content);
      }
      // Another step was taken while reading. It reads again when it is done.
      if (this.plugin.pending) return;
      this.contents = next;
    }
    if (!this.plugin.entriesIn(this.selected).length)
      this.selected = (entries.find((e) => e.dirty) ?? entries[0])?.id ?? "";
    this.render();
  }

  render() {
    if (!this.ready) return;
    const { git, entries } = this.plugin;
    const focused = this.contentEl.contains(document.activeElement);
    const scroll = this.list.scrollTop;
    this.top.toggle(entries.length > 0);
    this.renderTop();

    const kept = new Map<string, Section>();
    const elements = entries.map((entry) => {
      const key = this.keyOf(entry);
      const old = this.sections.get(entry.id);
      const spare = [old, this.previous.get(entry.id)].find((section) => section?.key === key);
      const section: Section = spare ?? { key, ...this.renderSection(entry) };
      // What was on screen is drawn again at once, so that it does not flash.
      if (old && old !== section) old.blocks.forEach(({ near }, i) => near && section.blocks[i]?.fill());
      // Reusing an editor would bring back its draft and its old input handlers.
      if (old && old !== section && !old.preview && !old.el.querySelector(".botre-review-input"))
        this.previous.set(entry.id, old);
      if (old && old !== section) old.el.replaceWith(section.el);
      kept.set(entry.id, section);
      section.el.toggleClass("is-selected", entry.id === this.selected || isInside(entry.id, this.selected));
      return section.el;
    });
    // A rendered chart can own observers and event listeners. Never cache a detached preview.
    for (const [id, old] of this.sections) {
      if (old.preview && old !== kept.get(id)) this.removeChild(old.preview);
    }
    for (const id of this.previews) if (!kept.has(id)) this.previews.delete(id);
    this.sections = kept;
    for (const id of this.previous.keys()) if (!kept.has(id)) this.previous.delete(id);
    if (!entries.length) elements.push(this.renderEmpty(!!git));
    // Moving an element resets it, so only touch the list when it changed.
    for (const old of [...this.list.children]) if (!elements.some((element) => element === old)) old.remove();
    elements.forEach((el, i) => {
      if (this.list.children[i] !== el) this.list.insertBefore(el, this.list.children[i] ?? null);
    });
    if (this.list.scrollTop !== scroll) this.list.scrollTop = scroll;

    const area = this.contentEl.querySelector<HTMLTextAreaElement>(".botre-review-input textarea");
    if (area) {
      fit(area);
      if (focused && document.activeElement !== area) {
        area.focus();
        area.setSelectionRange(area.value.length, area.value.length);
      }
    } else if (focused && !this.contentEl.contains(document.activeElement))
      this.contentEl.focus({ preventScroll: true });
    this.plugin.drawLists();
  }

  /** Everything a section shows. While this stays the same, the section is not drawn again. */
  private keyOf(entry: Entry) {
    const content = this.contents.get(entry.id);
    if (content && !versions.has(content)) versions.set(content, ++version);
    const { input } = this;
    return JSON.stringify([
      entry.items.map((i) => [i.path, i.x, i.y]),
      content && versions.get(content),
      this.isOpen(entry),
      this.previews.has(entry.id),
      this.plugin.comments.filter((n) => n.path === entry.id),
      input?.path === entry.id && { ...input, text: "" },
    ]);
  }

  private renderEmpty(hasGit: boolean) {
    const el = createDiv("botre-review-empty");
    if (!hasGit) {
      el.createEl("h2", { text: "No repository here" });
      el.createEl("p", { text: "Review needs a vault that is the top folder of a Git repository." });
      return el;
    }
    const conflicts = this.plugin.status?.conflicts ?? [];
    if (conflicts.length) {
      el.createEl("h2", { text: "Resolve the conflict first" });
      el.createEl("p", { text: conflicts.join(", ") });
      return el;
    }
    const ahead = this.plugin.status?.ahead ?? 0;
    const { busy } = this.plugin;
    const commits = plural(ahead, "commit");
    el.createEl("h2", { text: "Nothing to review" });
    el.createEl("p", {
      text: busy
        ? `Pushing ${commits}…`
        : ahead
          ? `${commits} ${ahead === 1 ? "is" : "are"} waiting to be pushed.`
          : "Your vault matches the last commit.",
    });
    if (busy || ahead) pushButton(el, busy, "mod-cta", () => this.plugin.push());
    return el;
  }

  private renderTop() {
    const { entries, status, busy } = this.plugin;
    this.top.empty();
    const done = entries.filter((e) => !e.dirty).length;
    this.top.createSpan({ text: `${done} of ${entries.length} staged` });
    if (status?.conflicts.length)
      this.top.createSpan({
        cls: "botre-review-warning",
        text: `${status.conflicts.length} in conflict. Resolve with Git first.`,
        attr: { "aria-label": status.conflicts.join("\n") },
      });
    this.top.createDiv("botre-review-space");
    const staged = entries.some((e) => e.staged);
    button(this.top, "Commit", () => this.plugin.commit(), "c", staged ? "mod-cta" : "");
    if (busy || status?.ahead) pushButton(this.top, busy, staged ? "" : "mod-cta", () => this.plugin.push());
  }

  private renderSection(entry: Entry) {
    const el = createEl("section", "botre-review-section");
    let blocks: Block[] = [];
    const open = this.isOpen(entry);
    const header = el.createEl("header");
    const fold = header.createEl("button", {
      cls: "clickable-icon",
      attr: { "aria-label": open ? "Fold" : "Unfold", "aria-expanded": String(open) },
    });
    setIcon(fold, open ? "chevron-down" : "chevron-right");
    fold.addEventListener("click", () => {
      this.selected = entry.id;
      this.toggleFold();
    });
    const slash = entry.settings ? 0 : entry.id.lastIndexOf("/") + 1;
    const title = header.createEl("button", {
      cls: "botre-review-title",
      attr: entry.settings ? {} : { "aria-label": "Open note" },
    });
    if (slash) title.createSpan({ cls: "botre-review-hint", text: entry.id.slice(0, slash) });
    title.createEl("strong", { text: entry.name });
    title.addEventListener("click", () => {
      if (this.app.vault.getFileByPath(entry.id)) this.openNote(entry.id);
      else this.select(entry.id);
    });

    const content = this.contents.get(entry.id);
    const text = content && isText(content);
    if (entry.settings)
      header.createSpan({ cls: "botre-review-hint", text: plural(entry.items.length, "file") });
    else if (text) {
      const { added, removed } = countWords(this.rowsOf(content));
      const stat = header.createSpan({
        cls: "botre-review-stat",
        attr: { "aria-label": "Words added and removed" },
      });
      stat.createSpan({ cls: "is-A", text: `+${added}` });
      stat.createSpan({ cls: "is-D", text: `−${removed}` });
    }
    const quiet = "botre-review-quiet";
    const tools = header.createDiv("botre-review-tools");
    const preview = this.previews.has(entry.id) && open;
    if (canPreview(entry, content))
      button(tools, preview ? "Diff" : "Preview", () => this.togglePreview(entry), "v", quiet);
    if (!entry.settings) button(tools, "Comment", () => this.commentOnNote(entry), "", quiet);
    if (this.app.vault.getFileByPath(entry.id)?.extension === "md")
      button(tools, "Edit", () => this.openNote(entry.id), "", quiet);
    button(tools, entry.dirty ? "Stage" : "Unstage", () => this.toggleStaged(entry.id), "", quiet);
    if (!entry.settings) button(tools, "Discard", () => this.discard(entry.id), "", `${quiet} is-D`);

    // Review comments stay in sight when their note is staged and folds.
    const comments = this.plugin.comments.filter((comment) => comment.path === entry.id);
    if (!open && !comments.length) return { el, blocks };
    const body = el.createDiv("botre-review-body");
    if (preview && canPreview(entry, content)) {
      for (const comment of comments) this.renderComment(body, comment, true);
      if (this.input?.path === entry.id && this.input.kind === "comment" && !this.input.id)
        this.renderInput(body);
      const target = body.createDiv("botre-review-preview markdown-rendered");
      const child = this.addChild(new MarkdownRenderChild(target));
      // Mount the section first so charts can measure their container.
      queueMicrotask(() => {
        if (!target.isConnected) return;
        void MarkdownRenderer.render(this.app, content.after.toString(), target, entry.id, child).catch(
          (error) => {
            target.empty();
            target.createEl("p", { cls: "mod-warning", text: `Preview failed: ${error}` });
          },
        );
      });
      return { el, blocks, preview: child };
    }
    if (!open) {
      for (const comment of comments) this.renderComment(body, comment, true);
      return { el, blocks };
    }
    if (entry.settings) this.renderSettings(body, entry);
    else if (text) blocks = this.renderText(body, entry, content);
    else if (content) this.renderFile(body, entry, content);
    return { el, blocks };
  }

  private renderSettings(body: HTMLElement, entry: Entry) {
    const shown = entry.items.filter((item) => !entry.dirty || isDirty(item));
    for (const item of shown.slice(0, 200)) {
      const row = body.createDiv("botre-review-item");
      const kind = item.y === "D" || (item.x === "D" && item.y === ".") ? "D" : item.head ? "M" : "A";
      row.createSpan({ cls: `botre-review-kind is-${kind}`, text: kind });
      row.createSpan({ cls: "botre-review-name", text: item.path });
    }
    if (shown.length > 200) body.createEl("p", { text: `And ${plural(shown.length - 200, "file")} more` });
  }

  private renderFile(body: HTMLElement, entry: Entry, { after }: Content) {
    if (!after) body.createEl("p", { text: "This file was deleted." });
    else if (IMAGE.test(entry.id))
      body.createEl("img", {
        attr: { src: this.app.vault.adapter.getResourcePath(entry.id), alt: entry.name },
      });
    else body.createEl("p", { text: "This file has no text to show." });
  }

  private rowsOf(content: Content) {
    let rows = this.rows.get(content);
    if (!rows) {
      rows = diffLines(content.before?.toString() ?? null, content.after?.toString() ?? null);
      this.rows.set(content, rows);
    }
    return rows;
  }

  private openedLines(path: string, { after }: Content) {
    let opened = this.opened.get(path);
    if (opened && opened.after !== after) {
      const [old, fresh] = [opened.after, after].map((text) => text?.toString() ?? null);
      opened = { after, lines: followLines(opened.lines, old, fresh) };
    }
    opened ??= { after, lines: new Set() };
    this.opened.set(path, opened);
    return opened.lines;
  }

  private renderText(body: HTMLElement, entry: Entry, content: Content) {
    const edited = entry.dirty && entry.staged;
    const message =
      entry.kind === "D"
        ? "This note was deleted. Stage it only if you meant to."
        : entry.kind === "A" && !edited
          ? "New note"
          : edited && "Changed since you staged it. Only the new edits are marked.";
    if (message) body.createEl("p", { cls: "botre-review-hint", text: message });

    const rows = this.rowsOf(content);
    const comments = this.plugin.comments.filter((comment) => comment.path === entry.id);
    // A comment goes below the last of its lines.
    const lastRow = (comment: Pick<ReviewComment, "quote" | "line">) => {
      const first = comment.quote === null ? -1 : findRow(rows, comment);
      return first < 0 ? -1 : first + lineCount(comment.quote) - 1;
    };
    const threads = new Map<number, ReviewComment[]>();
    for (const comment of comments) {
      const at = lastRow(comment);
      threads.set(at, [...(threads.get(at) ?? []), comment]);
    }
    const input = this.input?.path === entry.id ? this.input : null;
    const commentAt = input?.kind === "comment" && !input.id ? lastRow(input) : null;
    const commentRow = input?.kind === "comment" ? lastRow(input) : -1;
    const thread = (parent: HTMLElement, at: number) => {
      for (const comment of threads.get(at) ?? []) this.renderComment(parent, comment, at < 0);
      if (commentAt === at) this.renderInput(parent);
    };
    thread(body, -1);
    const editable = !!this.app.vault.getFileByPath(entry.id);
    const lines: HTMLElement[] = [];
    const drawLine = (parent: HTMLElement, index: number) => {
      const row = rows[index];
      const { before, after, changed } = row;
      const words = changed && before && after ? diffWords(before.text, after.text) : undefined;
      const has = (kind: Merged["kind"]) => words?.some((part) => part.kind === kind);
      let state = !changed ? "" : !before ? "is-added" : !after ? "is-removed" : "is-changed";
      if (words && !has("removed")) state += " has-only-added";
      if (words && !has("added")) state += " has-only-removed";
      const line = parent.createDiv(`botre-review-line ${state}`);
      lines[index] = line;
      this.lineRows.set(line, index);
      if (editable && after) line.addClass("is-editable");
      const commented = input?.kind === "comment" && input.quote !== null && commentRow >= 0;
      if (commented && index <= commentRow && index > commentRow - lineCount(input.quote))
        line.addClass("is-picked");
      if (after && input?.kind === "edit" && input.line === after.line) this.renderInput(line);
      else writeLine(line, rowText(row), words);
      thread(parent, index);
    };
    const opened = this.openedLines(entry.id, content);
    const isOpened = ({ after }: Row) => !!after && opened.has(after.line);
    // A line with a comment or an editor stays in sight.
    const pinned = new Set<number>();
    const pin = (last: number, count: number) => {
      for (let i = last - count + 1; last >= 0 && i <= last; i++) pinned.add(i);
    };
    for (const [last, list] of threads) for (const { quote } of list) pin(last, lineCount(quote));
    if (input?.kind === "comment") pin(commentRow, lineCount(input.quote));
    const typing = input?.kind === "edit" ? rows.findIndex((r) => r.after?.line === input.line) : commentRow;
    pin(typing, 1);
    const gaps = new Set(findGaps(rows, (row, i) => pinned.has(i) || isOpened(row)));

    const blocks: Block[] = [];
    const addBlock = (from: number, to: number) => {
      const el = createDiv("botre-review-block");
      // A guess is enough: the scroll position holds when the real height turns out different.
      const height = rows
        .slice(from, to)
        .reduce((sum, row) => sum + Math.ceil((rowText(row).length + 1) / 100), 0);
      el.setCssProps({ "--height": `${height * 28}px` });
      el.addClass("is-waiting");
      let filled = false;
      const block: Block = {
        from,
        near: false,
        fill: () => {
          if (filled) return;
          filled = true;
          for (let i = from; i < to; i++) drawLine(el, i);
          el.removeClass("is-waiting");
        },
      };
      blocks.push(block);
      this.blocks.set(el, block);
      this.observer.observe(el);
      if (typing >= from && typing < to) block.fill();
      return el;
    };
    const addBlocks = (from: number, to: number) => {
      const els: HTMLElement[] = [];
      for (; from < to; from += BLOCK_ROWS) els.push(addBlock(from, Math.min(from + BLOCK_ROWS, to)));
      return els;
    };
    const addGap = (gap: Gap) => {
      const text = `Show ${plural(gap.to - gap.from, "unchanged line")}`;
      const bar = button(body, text, () => open(gap, bar), "", "botre-review-gap");
    };
    // Opens in place. Drawing the whole note again could move what is on screen.
    const open = (gap: Gap, bar: HTMLElement) => {
      gaps.delete(gap);
      for (const { after } of rows.slice(gap.from, gap.to)) if (after) opened.add(after.line);
      this.previous.delete(entry.id);
      bar.replaceWith(...addBlocks(gap.from, gap.to));
      blocks.sort((a, b) => a.from - b.from);
      blocks.find(({ from }) => from === gap.from)?.fill();
    };

    // Lines that are hidden, or that were opened by hand, do not count towards the limit.
    let end = 0;
    let start = 0;
    let left = MAX_ROWS;
    for (const gap of [...gaps, { from: rows.length, to: rows.length }]) {
      while (end < gap.from && (left > 0 || isOpened(rows[end]))) if (!isOpened(rows[end++])) left--;
      body.append(...addBlocks(start, end));
      if (end < gap.from) break;
      if (gap.to > gap.from) addGap(gap);
      start = end = gap.to;
    }
    const indexOf = (target: EventTarget | null) => {
      const line = target instanceof Element && target.closest<HTMLElement>(".botre-review-line");
      return line ? (this.lineRows.get(line) ?? -1) : -1;
    };

    body.addEventListener("pointermove", (event) => {
      if (this.picking) return;
      const { left } = body.getBoundingClientRect();
      const direct = indexOf(event.target);
      // In the margin, the line is the one beside the mouse.
      const index = direct < 0 ? indexOf(document.elementFromPoint(left + 40, event.clientY)) : direct;
      const line = lines[index];
      const { input } = this;
      const typing =
        input?.kind === "edit" && input.path === entry.id && input.line === rows[index]?.after?.line;
      if (!line || typing) return this.plus.remove();
      if (this.plus.parentElement !== line) line.prepend(this.plus);
      // A long line wraps. The button goes beside the part under the mouse.
      const { top, height } = line.getBoundingClientRect();
      const step = parseFloat(getComputedStyle(line).lineHeight) || height;
      const last = Math.max(0, Math.round(height / step) - 1);
      const part = Math.min(last, Math.max(0, Math.floor((event.clientY - top - 2) / step)));
      this.plus.setCssProps({ "--top": `${part * step}px` });
      this.plus.onpointerdown = (event) => {
        if (event.button !== 0) return;
        // A comment only covers lines that are in sight, so a drag stops at a gap.
        const reaches = (at: number) =>
          ![...gaps].some(({ from }) => from > Math.min(index, at) && from < Math.max(index, at));
        this.pickLines(event, lines, index, reaches, (from, to) => {
          const picked = rows.slice(from, to + 1).map(rowText);
          while (picked.length > 1 && !picked.at(-1)?.trim()) picked.pop();
          const quote = picked.join("\n");
          this.type({ kind: "comment", path: entry.id, quote, line: from, id: null, text: "" });
        });
      };
    });
    body.addEventListener("pointerleave", () => {
      if (!this.picking) this.plus.remove();
    });
    body.addEventListener("click", (event) => {
      // Selecting text, or letting go of the + button, is not a wish to edit.
      if (this.picking || this.input || !getSelection()?.isCollapsed) return;
      const after = rows[indexOf(event.target)]?.after;
      if (!after || !editable) return;
      this.type({ kind: "edit", path: entry.id, line: after.line, before: after.text, text: after.text });
    });
    if (end < rows.length)
      body.createEl("p", {
        cls: "botre-review-warning",
        text: `${plural(rows.length - end, "more line")} ${rows.length - end === 1 ? "is" : "are"} not shown. Open the note to read them.`,
      });
    return blocks;
  }

  /** Lets a drag from the + button cover several lines, scrolling when it nears an edge. */
  private pickLines(
    event: PointerEvent,
    lines: HTMLElement[],
    start: number,
    reaches: (at: number) => boolean,
    done: (from: number, to: number) => void,
  ) {
    event.preventDefault();
    this.picking = true;
    const { list } = this;
    let { clientX: x, clientY: y } = event;
    let end = start;
    let frame = 0;
    const range = () => [Math.min(start, end), Math.max(start, end)] as const;
    const mark = () => {
      const [from, to] = range();
      lines.forEach((line, i) => line.toggleClass("is-picked", i >= from && i <= to));
    };
    const follow = () => {
      const { top, bottom } = list.getBoundingClientRect();
      if (y < top + 60) list.scrollTop -= 12;
      else if (y > bottom - 60) list.scrollTop += 12;
      const row = document.elementFromPoint(x, y)?.closest<HTMLElement>(".botre-review-line");
      const at = row ? (this.lineRows.get(row) ?? -1) : -1;
      // The mouse can be over a line of another note.
      if (at >= 0 && lines[at] === row && at !== end && reaches(at)) {
        end = at;
        mark();
      }
      frame = requestAnimationFrame(follow);
    };
    const move = (event: PointerEvent) => ([x, y] = [event.clientX, event.clientY]);
    const stop = (event: PointerEvent) => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", stop);
      document.removeEventListener("pointercancel", stop);
      // The click that follows must not close the new comment.
      setTimeout(() => (this.picking = false));
      if (event.type !== "pointerup") return lines.forEach((line) => line.removeClass("is-picked"));
      // Open it right away. Anything typed before it is there would run as a shortcut.
      this.finishInput();
      done(...range());
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", stop);
    document.addEventListener("pointercancel", stop);
    mark();
    frame = requestAnimationFrame(follow);
  }

  private renderComment(body: HTMLElement, comment: ReviewComment, showQuote: boolean) {
    if (this.input?.kind === "comment" && this.input.id === comment.id) return this.renderInput(body);
    const el = body.createDiv("botre-review-comment");
    const text = el.createDiv("botre-review-comment-text");
    // The line it was about is gone, so the quote says what it was.
    if (showQuote && comment.quote !== null) text.createEl("blockquote", { text: comment.quote });
    const count = lineCount(comment.quote);
    if (!showQuote && count > 1) text.createDiv({ cls: "botre-review-hint", text: `On ${count} lines` });
    text.createDiv({ text: comment.text });
    button(el, "Edit", () => this.type({ kind: "comment", ...comment }), "", "botre-review-quiet");
    button(
      el,
      "Delete",
      () => {
        const left = this.plugin.comments.filter((n) => n.id !== comment.id);
        this.plugin.changeComments("Review comment is back", left);
        this.render();
      },
      "",
      "botre-review-quiet is-D",
    );
  }

  private renderInput(parent: HTMLElement) {
    const { input } = this;
    if (!input) return;
    const el = parent.createDiv(`botre-review-input is-${input.kind}`);
    // Save and Cancel would otherwise bubble to the line and open the editor again.
    el.addEventListener("click", (event) => event.stopPropagation());
    const label = input.kind === "comment" ? "Review comment" : "Edit line";
    const area = el.createEl("textarea", { text: input.text, attr: { rows: "1", "aria-label": label } });
    area.value = input.text;
    if (input.kind === "comment") area.placeholder = "Comment for yourself or an agent";
    area.addEventListener("input", () => {
      input.text = area.value;
      fit(area);
    });
    area.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === "Escape") this.type(null);
      else if (event.key === "Enter" && !event.shiftKey) this.finishInput();
      else return;
      event.preventDefault();
    });
    const actions = el.createDiv("botre-review-actions");
    button(
      actions,
      input.kind === "comment" ? "Save comment" : "Save",
      () => this.finishInput(),
      "Enter",
      "mod-cta",
    );
    button(actions, "Cancel", () => this.type(null), "Esc");
  }

  private type(input: Input | null) {
    this.input = input;
    if (input) this.selected = input.path;
    if (input?.kind === "edit") this.previews.delete(input.path);
    this.contentEl.focus({ preventScroll: true });
    this.render();
  }

  private finishInput() {
    const { input } = this;
    this.input = null;
    if (input) void this.saveInput(input);
  }

  private async saveInput(input: Input) {
    if (input.kind === "edit") {
      const content = this.contents.get(input.path);
      const text =
        content?.after && replaceLine(content.after.toString(), input.line, input.before, input.text);
      const changed = input.text !== input.before;
      if (changed && content && text) this.contents.set(input.path, { ...content, after: Buffer.from(text) });
      this.render();
      if (!changed) return;
      // Put the text back when it could not be saved, so it is not lost.
      const saved = await this.plugin.editLine(input.path, input.line, input.before, input.text);
      if (!saved && !this.input) this.type(input);
      return;
    }
    const text = input.text.trim();
    const { comments } = this.plugin;
    const old = comments.find((comment) => comment.id === input.id);
    if (text && text !== old?.text) {
      const { path, quote, line } = input;
      const comment = { id: old?.id ?? Date.now(), path, quote, line, text };
      const next = old ? comments.map((n) => (n === old ? comment : n)) : [...comments, comment];
      this.plugin.changeComments(old ? "Edit undone" : "Review comment removed", next);
    }
    this.render();
  }

  private isOpen(entry: Entry) {
    return !(this.folded.get(entry.id) ?? !entry.dirty);
  }

  select(id: string, jump = false) {
    if (this.plugin.entriesIn(id).length) {
      this.selected = id;
      // Show the selection in the list, even when its folder was folded.
      for (const folder of foldersOf(isFolder(id) ? id.slice(0, -1) : id))
        this.plugin.foldedFolders.delete(folder);
    }
    this.render();
    if (!jump) return;
    const [first] = this.plugin.entriesIn(this.selected);
    if (!first) return;
    // Draw what is about to be on screen before going there.
    const at = this.plugin.entries.indexOf(first);
    for (const { id } of this.plugin.entries.slice(at, at + 3)) this.sections.get(id)?.blocks[0]?.fill();
    this.sections.get(first.id)?.el.scrollIntoView({ block: "start" });
  }

  private move(step: number) {
    const { nodes } = this.plugin;
    const at = nodes.findIndex((node) => node.id === this.selected) + step;
    if (nodes[at]) this.select(nodes[at].id, true);
  }

  /** Goes to the next note that still needs a look, in the order they are listed. */
  private next(from: number, jump: boolean) {
    const { entries } = this.plugin;
    const next = entries.slice(from).find((e) => e.dirty) ?? entries.find((e) => e.dirty) ?? entries[from];
    if (next) this.select(next.id, jump);
  }

  /** Closes or opens the selected folder. On a note, closing goes to the folder it is in. */
  private fold(close: boolean) {
    const { selected, plugin } = this;
    const parent = foldersOf(isFolder(selected) ? selected.slice(0, -1) : selected).at(-1);
    if (isFolder(selected) && plugin.foldedFolders.has(selected) !== close) plugin.toggleFolder(selected);
    else if (close && parent) this.select(parent);
  }

  private togglePreview(entry: Entry) {
    if (!canPreview(entry, this.contents.get(entry.id))) return;
    this.finishInput();
    if (this.isOpen(entry) && this.previews.has(entry.id)) this.previews.delete(entry.id);
    else {
      this.previews.add(entry.id);
      if (!this.isOpen(entry)) this.folded.set(entry.id, false);
    }
    this.select(entry.id, true);
  }

  private toggleFold() {
    const { entry, selected } = this;
    if (isFolder(selected)) this.plugin.toggleFolder(selected);
    if (!entry) return;
    this.folded.set(entry.id, this.isOpen(entry));
    this.select(entry.id, true);
  }

  /** Stages a note or a whole folder, or unstages it when all of it is staged. */
  async toggleStaged(id: string, jump = false) {
    const { plugin } = this;
    const entries = plugin.entriesIn(id);
    if (!entries.length) return;
    this.finishInput();
    const dirty = entries.filter((e) => e.dirty);
    const end = plugin.entries.indexOf(entries[entries.length - 1]) + 1;
    this.selected = id;
    for (const entry of entries) this.folded.delete(entry.id);
    if (!dirty.length) {
      void plugin.unstage(entries);
      this.select(id, jump);
      return;
    }
    // What was on screen at this moment, not what may be there once Git gets to it.
    const seen = new Map(dirty.map((e) => [e.id, this.contents.get(e.id)?.after]));
    const staged = plugin.stage(dirty, (path) => seen.get(path));
    if (isFolder(id)) this.nextNode(id, jump);
    else this.next(end - 1, jump);
    if (!(await staged)) this.select(id, jump);
  }

  /** After a folder, goes to the next folder or note that still has something to review. */
  private nextNode(folder: string, jump: boolean) {
    const { nodes } = this.plugin;
    const waiting = (id: string) => this.plugin.entriesIn(id).some((e) => e.dirty);
    const from = nodes.findIndex((node) => node.id === folder);
    const open = (id: string) => !isInside(folder, id) && waiting(id);
    const next = nodes.slice(from + 1).find((n) => open(n.id)) ?? nodes.find((n) => open(n.id));
    this.select(next?.id ?? folder, jump);
  }

  private openNote(path: string) {
    const file = this.app.vault.getFileByPath(path);
    if (!file) return new Notice("This note was deleted. Discard that to edit it");
    void this.app.workspace.getLeaf("tab").openFile(file, { state: { mode: "source" } });
  }

  private async discard(id: string) {
    this.finishInput();
    const { plugin } = this;
    // The entries are replaced on every refresh, so look this one up again.
    const at = plugin.entries.findIndex((e) => e.id === id);
    const entry = plugin.entries[at];
    const content = this.contents.get(id);
    if (entry?.settings) return new Notice("Settings can only be discarded with Git itself");
    if (!entry || !content) return;
    const discarded = plugin.discard(entry, content.after);
    const left = plugin.entries;
    const next = left.slice(at).find((e) => e.dirty) ?? left[at] ?? left.at(-1);
    this.select(next?.id ?? "", true);
    if (!(await discarded)) this.select(id, true);
  }

  private commentOnNote(entry = this.entry) {
    if (!entry || entry.settings) return;
    this.finishInput();
    this.folded.set(entry.id, false);
    this.type({ kind: "comment", path: entry.id, quote: null, line: -1, id: null, text: "" });
    this.select(entry.id, true);
  }

  /** Also gets the keys pressed in the sidebar list. */
  onKey(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const { target } = event;
    if (!(target instanceof Element)) return;
    if (target.closest("input, textarea, select, [contenteditable=true], .botre-review-preview")) return;
    // A button that has the keyboard focus answers to these itself.
    const isRow = target.matches(".botre-review-node > .botre-review-item");
    if (target.matches("button") && !isRow && (event.key === " " || event.key === "Enter")) return;
    const { entry } = this;
    const actions: Record<string, () => unknown> = {
      j: () => this.move(1),
      k: () => this.move(-1),
      ArrowDown: () => this.move(1),
      ArrowUp: () => this.move(-1),
      ArrowLeft: () => this.fold(true),
      h: () => this.fold(true),
      ArrowRight: () => this.fold(false),
      l: () => this.fold(false),
      Enter: () => this.toggleFold(),
      " ": () => this.toggleStaged(this.selected, true),
      d: () => (entry ? this.discard(entry.id) : new Notice("Discard one note at a time")),
      e: () => entry && !entry.settings && this.openNote(entry.id),
      v: () => entry && this.togglePreview(entry),
      n: () => this.commentOnNote(),
      z: () => this.plugin.undo(),
      c: () => this.plugin.commit(),
      p: () => this.plugin.push(),
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    // Holding a key down must not stage or discard a row of notes.
    if (event.repeat && !["j", "k", "ArrowDown", "ArrowUp"].includes(event.key)) return;
    action();
  }
}

const versions = new WeakMap<Content, number>();
let version = 0;

const equal = (a: Content, b: Content) =>
  (["before", "after"] as const).every((side) => {
    const [x, y] = [a[side], b[side]];
    return x && y ? x.equals(y) : x === y;
  });

/** Git's own test: a file with a zero byte near the start is not text. */
const isText = ({ before, after }: Content) =>
  [before, after].every((content) => !content?.subarray(0, 8000).includes(0));

function canPreview(entry: Entry, content?: Content): content is Content & { after: Buffer } {
  return !entry.settings && /\.md$/i.test(entry.id) && !!content?.after && isText(content);
}

function fit(area: HTMLTextAreaElement) {
  area.setCssStyles({ height: "auto" });
  area.setCssStyles({ height: `${area.scrollHeight + area.offsetHeight - area.clientHeight}px` });
}

/** Writes a line as its Markdown source, lightly styled, with the changed words marked. */
function writeLine(el: HTMLElement, text: string, parts: Merged[] = [{ kind: "same", text }]) {
  if (/^#{1,6} /.test(text)) el.addClass("is-heading");
  if (!text.trim()) el.addClass("is-blank");
  for (const { kind, text } of parts) {
    const target = kind === "same" ? el : el.createEl(kind === "added" ? "ins" : "del");
    for (const piece of text.split(/(\*\*[^*]+\*\*|\[\[[^\]]+\]\]|`[^`]+`)/)) {
      const cls = piece.startsWith("**") ? "is-bold" : piece.startsWith("[[") ? "is-link" : "is-code";
      if (/^(\*\*.+\*\*|\[\[.+\]\]|`.+`)$/.test(piece)) target.createSpan({ cls, text: piece });
      else if (piece) target.appendText(piece);
    }
  }
}

/** While a push runs, the button says so and spins, so that the view does not look frozen. */
function pushButton(parent: HTMLElement, busy: string, cls: string, run: () => unknown) {
  if (!busy) return button(parent, "Push", run, "p", cls);
  const el = parent.createEl("button", { cls: `${cls} botre-review-busy`, attr: { disabled: "" } });
  setIcon(el.createSpan(), "loader-circle");
  el.createSpan({ text: busy });
  return el;
}
