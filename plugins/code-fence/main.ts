import { EditorView } from "@codemirror/view";
import { Plugin } from "obsidian";
import { findFences } from "../../shared/fence";
import { detectLanguage } from "./detect";

export default class CodeFencePlugin extends Plugin {
  onload() {
    this.registerEditorExtension(
      EditorView.updateListener.of((update) => {
        if (!update.selectionSet) return;
        const { doc, selection } = update.state;
        const left = doc.lineAt(update.changes.mapPos(update.startState.selection.main.head)).number - 1;
        const entered = doc.lineAt(selection.main.head).number - 1;
        // Edits cannot be dispatched while an update is in progress.
        if (left !== entered) queueMicrotask(() => label(update.view, left, entered));
      }),
    );
  }
}

function label(view: EditorView, left: number, entered: number) {
  const { doc } = view.state;
  const fence = findFences(doc.toString().split("\n")).find((f) => left >= f.start && left <= f.end);
  if (!fence || fence.language || (entered >= fence.start && entered <= fence.end)) return;
  const language = detectLanguage(fence.content);
  if (language) view.dispatch({ changes: { from: doc.line(fence.start + 1).to, insert: language } });
}
