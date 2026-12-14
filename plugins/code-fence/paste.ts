import type { EditorState, TransactionSpec } from "@codemirror/state";
import { isFenced } from "../../shared/fence.ts";
import { detectLanguage } from "./detect.ts";

// Formatted web pages are left to Obsidian. Code editors only copy colored spans.
const PAGE = /<(p|h[1-6]|ul|ol|table|a|img|blockquote)\b/i;
const MARKDOWN = /^\s*(```|~~~)|^#{2,6} |\[\[|\]\(\w+:|^\s*[-*] \[.\] |^> /m;

/** The language of pasted code, or null for anything that should paste as usual. */
export function pastedLanguage(text: string, html: string): string | null {
  if (!text.trim().includes("\n") || PAGE.test(html) || MARKDOWN.test(text)) return null;
  return detectLanguage(text.trim());
}

interface PasteEvent {
  clipboardData: { files: { length: number }; getData(type: string): string } | null;
  defaultPrevented: boolean;
  preventDefault(): void;
}

export function pasteCode(
  event: PasteEvent,
  view: { state: EditorState; dispatch(spec: TransactionSpec): void },
) {
  const clipboard = event.clipboardData;
  if (event.defaultPrevented || !clipboard || clipboard.files.length) return;
  const language = pastedLanguage(clipboard.getData("text/plain"), clipboard.getData("text/html"));
  if (!language) return;
  if (view.state.selection.ranges.length > 1) return;
  const { doc } = view.state;
  const { from, to } = view.state.selection.main;
  const first = doc.lineAt(from);
  const last = doc.lineAt(to);
  // A block needs lines of its own.
  if (doc.sliceString(first.from, from).trim() || doc.sliceString(to, last.to).trim()) return;
  const lines = doc.toString().split("\n");
  if (isFenced(lines, first.number - 1) || inProperties(lines, first.number - 1)) return;

  event.preventDefault();
  const code = clipboard
    .getData("text/plain")
    .replace(/\r\n?/g, "\n")
    .replace(/^([ \t]*\n)+|\s+$/g, "");
  // Two steps, so that undoing once leaves the plain text.
  view.dispatch({
    changes: { from: first.from, to: last.to, insert: code },
    selection: { anchor: first.from + code.length },
    userEvent: "input.paste",
  });
  const open = `\`\`\`${language}\n`;
  const close = "\n```\n";
  view.dispatch({
    changes: [
      { from: first.from, insert: open },
      { from: first.from + code.length, insert: close },
    ],
    selection: { anchor: first.from + open.length + code.length + close.length },
    scrollIntoView: true,
    userEvent: "input.paste",
  });
}

function inProperties(lines: string[], line: number) {
  if (lines[0] !== "---") return false;
  const end = lines.indexOf("---", 1);
  return end === -1 || line <= end;
}
