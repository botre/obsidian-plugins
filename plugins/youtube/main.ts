import { EditorView } from "@codemirror/view";
import { Keymap, Notice, Plugin } from "obsidian";
import { parseVideo, videoAt, type Video } from "./parse.ts";
import { VIEW, YouTubeView } from "./view.ts";

export default class YouTubePlugin extends Plugin {
  onload() {
    this.registerView(VIEW, (leaf) => new YouTubeView(leaf));
    // Before Obsidian's own handlers, which would open the browser.
    this.registerDomEvent(document, "click", (event) => this.onClick(event), { capture: true });
    this.addCommand({
      id: "open-link-under-cursor",
      name: "Open YouTube link under cursor",
      editorCallback: (editor) => {
        const cursor = editor.getCursor();
        const video = videoAt(editor.getLine(cursor.line), cursor.ch, true);
        if (video) void this.open(video);
        else new Notice("No YouTube link under the cursor.");
      },
    });
  }

  private onClick(event: MouseEvent) {
    if (event.button !== 0 || Keymap.isModEvent(event) || event.shiftKey || event.altKey) return;
    if (!(event.target instanceof Element)) return;
    const video = videoOf(event.target);
    if (!video) return;
    event.preventDefault();
    event.stopPropagation();
    void this.open(video);
  }

  /** Plays the video in the YouTube pane, which opens beside the note the first time. */
  async open(video: Video) {
    const { workspace } = this.app;
    const leaf = workspace.getLeavesOfType(VIEW)[0] ?? workspace.getLeaf("split", "vertical");
    await leaf.setViewState({ type: VIEW, state: { video, play: true }, active: true });
    await workspace.revealLeaf(leaf);
  }
}

/** The YouTube video that a clicked element links to, in reading view or in the editor. */
function videoOf(target: Element): Video | null {
  const anchor = target.closest("a[href]");
  if (anchor && !anchor.closest(".cm-content .cm-line")) return parseVideo(anchor.getAttribute("href") ?? "");
  // Obsidian opens links from the underlined text and the arrow after it. Elsewhere, a click places the cursor.
  const span = target.closest(".cm-underline, .external-link, a[href]");
  const editor = span?.closest<HTMLElement>(".markdown-source-view.is-live-preview .cm-editor");
  if (!span || !editor) return null;
  const view = EditorView.findFromDOM(editor);
  if (!view) return null;
  const pos = view.posAtDOM(span);
  const line = view.state.doc.lineAt(pos);
  return videoAt(line.text, pos - line.from);
}
