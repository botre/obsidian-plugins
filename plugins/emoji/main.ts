import {
  EditorSuggest,
  Plugin,
  type App,
  type Editor,
  type EditorPosition,
  type EditorSuggestContext,
} from "obsidian";
import entries from "virtual:emoji";
import { byName, search, type Entry } from "./search";

const QUERY = /(?:^|[\s([{>*_"'])(:([a-z0-9_+-]{2,}):?)$/i;

export default class EmojiPlugin extends Plugin {
  recent: string[] = [];

  async onload() {
    this.recent = ((await this.loadData()) as { recent?: string[] } | null)?.recent ?? [];
    this.registerEditorSuggest(new EmojiSuggest(this.app, this));
  }

  use(emoji: string) {
    this.recent = [emoji, ...this.recent.filter((other) => other !== emoji)].slice(0, 40);
    void this.saveData({ recent: this.recent });
  }
}

class EmojiSuggest extends EditorSuggest<Entry> {
  constructor(
    app: App,
    private plugin: EmojiPlugin,
  ) {
    super(app);
    this.limit = 12;
  }

  onTrigger(cursor: EditorPosition, editor: Editor) {
    const before = editor.getLine(cursor.line).slice(0, cursor.ch);
    const match = QUERY.exec(before);
    if (!match || isCode(editor, cursor.line, before)) return null;
    const start = { line: cursor.line, ch: cursor.ch - match[1].length };
    if (match[1].endsWith(":")) {
      const entry = byName(entries, match[2]);
      if (entry) {
        // Replacing inside a trigger check would re-enter the suggester.
        queueMicrotask(() => {
          if (editor.getRange(start, cursor) !== match[1]) return;
          editor.replaceRange(entry[0], start, cursor);
          this.plugin.use(entry[0]);
        });
      }
      return null;
    }
    return { start, end: cursor, query: match[2] };
  }

  getSuggestions(context: EditorSuggestContext) {
    return search(entries, context.query, this.plugin.recent);
  }

  renderSuggestion([emoji, names]: Entry, el: HTMLElement) {
    el.addClass("botre-emoji");
    el.createSpan({ cls: "botre-emoji-char", text: emoji });
    el.createSpan({ text: names.split(" ")[0].replace(/_/g, " ") });
  }

  selectSuggestion([emoji]: Entry) {
    if (!this.context) return;
    const { editor, start, end } = this.context;
    editor.replaceRange(emoji, start, end);
    editor.setCursor({ line: start.line, ch: start.ch + emoji.length });
    this.plugin.use(emoji);
    this.close();
  }
}

function isCode(editor: Editor, line: number, before: string) {
  if ((before.match(/`/g)?.length ?? 0) % 2) return true;
  if (!editor.getValue().includes("```")) return false;
  // An open block has no closing fence yet, so count fences instead of pairing them.
  let open = false;
  for (let i = 0; i < line; i++) if (/^ {0,3}(```|~~~)/.test(editor.getLine(i))) open = !open;
  return open;
}
