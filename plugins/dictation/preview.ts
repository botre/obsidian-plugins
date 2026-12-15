import { isolateHistory } from "@codemirror/commands";
import { StateEffect, StateField, Transaction, type EditorState } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";

/** `opening` waits for the microphone, and `finishing` for the last words. */
export type Phase = "opening" | "recording" | "finishing";

interface Preview {
  pos: number;
  text: string;
  phase: Phase;
}

const setPreview = StateEffect.define<Preview | null>();

class PreviewWidget extends WidgetType {
  private text: string;
  private phase: Phase;

  constructor(text: string, phase: Phase) {
    super();
    this.text = text;
    this.phase = phase;
  }
  eq(other: PreviewWidget) {
    return other.text === this.text && other.phase === this.phase;
  }
  toDOM() {
    const el = document.createElement("span");
    el.append(document.createElement("span"), document.createElement("span"));
    el.children[0].className = "botre-dictation-text";
    el.children[1].className = "botre-dictation-cursor";
    this.updateDOM(el);
    return el;
  }
  /** Keeps the element, so the colors do not start over at every word. */
  updateDOM(el: HTMLElement) {
    el.className = `botre-dictation is-${this.phase}`;
    el.children[0].textContent = this.text;
    return true;
  }
}

/** What was heard so far. It is drawn at the cursor, and is not part of the note yet. */
export const preview = StateField.define<Preview | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setPreview)) return effect.value;
    return value && tr.docChanged ? { ...value, pos: tr.changes.mapPos(value.pos, 1) } : value;
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) =>
      value
        ? Decoration.set(
            Decoration.widget({ widget: new PreviewWidget(value.text, value.phase), side: 1 }).range(
              value.pos,
            ),
          )
        : Decoration.none,
    ),
    EditorView.editorAttributes.from(field, (value): Record<string, string> =>
      value ? { class: "botre-dictating" } : {},
    ),
  ],
});

/** Opens the preview at the cursor, and takes back the space that the held key typed. */
export function openPreview(view: EditorView) {
  const { head } = view.state.selection.main;
  const typed = head > 0 && view.state.sliceDoc(head - 1, head) === " ";
  const pos = typed ? head - 1 : head;
  view.dispatch({
    changes: typed ? { from: pos, to: head } : undefined,
    effects: [setPreview.of({ pos, text: "", phase: "opening" }), EditorView.scrollIntoView(pos)],
    // Undo should not bring the space back.
    annotations: Transaction.addToHistory.of(false),
  });
}

export function updatePreview(view: EditorView, phase: Phase, text: string) {
  const now = view.state.field(preview, false);
  if (now)
    view.dispatch({ effects: setPreview.of({ pos: now.pos, phase, text: fit(view.state, now.pos, text) }) });
}

/** Closes the preview, and writes the text in its place as one step to undo. */
export function closePreview(view: EditorView, text = "") {
  const now = view.state.field(preview, false);
  if (!now) return;
  const insert = fit(view.state, now.pos, text);
  const follows = view.state.selection.main.empty && view.state.selection.main.head === now.pos;
  view.dispatch({
    effects: setPreview.of(null),
    ...(insert && {
      changes: { from: now.pos, insert },
      selection: follows ? { anchor: now.pos + insert.length } : undefined,
      scrollIntoView: follows,
      userEvent: "input.dictation",
      annotations: isolateHistory.of("full"),
    }),
  });
}

/** Adds the spaces that keep the text apart from the words around it. */
function fit(state: EditorState, pos: number, text: string) {
  const words = text.trim();
  if (!words) return "";
  const before = state.sliceDoc(Math.max(0, pos - 1), pos);
  const after = state.sliceDoc(pos, pos + 1);
  return (/^$|[\s([{"'“‘«/-]/.test(before) ? "" : " ") + words + (/[\p{L}\p{N}]/u.test(after) ? " " : "");
}
