import type { Range, Text } from "@codemirror/state";
import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from "@codemirror/view";
import { findFences } from "../../shared/fence";
import { findWords, parseMeta } from "./meta";

const WORD = Decoration.mark({ class: "botre-code-word" });

/** Marks lines and words in the editor. */
export const highlighter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = decorate(view.state.doc);
    }
    update(update: ViewUpdate) {
      if (update.docChanged) this.decorations = decorate(update.state.doc);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

function decorate(doc: Text): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  for (const fence of findFences(doc.toString().split("\n"))) {
    const meta = parseMeta(fence.language);
    if (!meta) continue;
    if (meta.title)
      ranges.push(
        Decoration.line({ class: "botre-code-title", attributes: { "data-title": meta.title } }).range(
          doc.line(fence.start + 1).from,
        ),
      );
    for (let n = 1; n < fence.end - fence.start; n++) {
      const line = doc.line(fence.start + 1 + n);
      const mark = meta.lines.get(n);
      const numbered = meta.firstNumber !== undefined;
      if (mark || numbered)
        ranges.push(
          Decoration.line({
            class: [mark && `botre-code-${mark}`, numbered && "botre-code-numbered"]
              .filter(Boolean)
              .join(" "),
            attributes: numbered ? { "data-line": String(meta.firstNumber! + n - 1) } : {},
          }).range(line.from),
        );
      for (const [from, to] of findWords(line.text, meta.words))
        ranges.push(WORD.range(line.from + from, line.from + to));
    }
  }
  return Decoration.set(ranges, true);
}
