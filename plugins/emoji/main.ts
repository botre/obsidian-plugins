import {
  EditorSuggest,
  Plugin,
  type App,
  type Editor,
  type EditorPosition,
  type EditorSuggestContext,
} from "obsidian";
import { lazyEngine } from "../../shared/engine";
import type * as Engine from "./engine";
import type { Entry } from "./search";

const QUERY = /(?:^|[\s([{>*_"'])(:([a-z0-9_+-]{2,}):?)$/i;

export default class EmojiPlugin extends Plugin {
  private engine = lazyEngine<typeof Engine>(this);
  private recent: Promise<string[]> | undefined;

  onload() {
    this.registerEditorSuggest(new EmojiSuggest(this.app, this));
  }

  private loadRecent = () => (this.recent ??= this.loadData().then((data) => data?.recent ?? []));

  async search(query: string) {
    const [engine, recent] = await Promise.all([this.engine(), this.loadRecent()]);
    return engine.search(query, recent);
  }

  async byName(name: string) {
    return (await this.engine()).byName(name);
  }

  async use(emoji: string) {
    const recent = [emoji, ...(await this.loadRecent()).filter((other: string) => other !== emoji)].slice(
      0,
      40,
    );
    this.recent = Promise.resolve(recent);
    await this.saveData({ recent });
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
    if (!match[1].endsWith(":")) return { start, end: cursor, query: match[2] };
    void this.replace(editor, start, cursor, match[1], match[2]);
    return null;
  }

  private async replace(
    editor: Editor,
    start: EditorPosition,
    end: EditorPosition,
    text: string,
    name: string,
  ) {
    const entry = await this.plugin.byName(name);
    if (!entry || editor.getRange(start, end) !== text) return;
    editor.replaceRange(entry[0], start, end);
    void this.plugin.use(entry[0]);
  }

  getSuggestions(context: EditorSuggestContext) {
    return this.plugin.search(context.query);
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
    void this.plugin.use(emoji);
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
