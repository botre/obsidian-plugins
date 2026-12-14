import { loadPrism, TFile, type App, type MarkdownPostProcessorContext } from "obsidian";
import { findFences } from "../../shared/fence";
import { findWords, parseMeta, type Meta } from "./meta";

/** Marks lines and words in reading view, where Obsidian has already drawn the block. */
export async function highlightBlocks(app: App, el: HTMLElement, context: MarkdownPostProcessorContext) {
  const codes = [...el.querySelectorAll<HTMLElement>("pre > code")];
  if (!codes.length) return;
  const source = await readSource(app, el, context);
  const lines = source.map((line) => line.replace(/^(\s*>\s?)+/, ""));
  const fences = findFences(lines);
  const jobs: [HTMLElement, Meta][] = [];
  for (const code of codes) {
    const text = trim(code.textContent);
    const at = fences.findIndex((fence) => trim(fence.content) === text);
    if (at === -1) continue;
    const [fence] = fences.splice(at, 1);
    const meta = parseMeta(fence.language);
    if (meta) jobs.push([code, meta]);
  }
  if (!jobs.length) return;
  // Obsidian colors the code as soon as this has loaded, and would undo the lines if they came first.
  await loadPrism();
  await Promise.resolve();
  for (const [code, meta] of jobs) apply(code, meta);
}

async function readSource(app: App, el: HTMLElement, context: MarkdownPostProcessorContext) {
  const section = context.getSectionInfo(el);
  if (section) return section.text.split("\n").slice(section.lineStart, section.lineEnd + 1);
  // Obsidian does not say where callouts in the editor and exported pages come from, so search the whole note.
  const file = app.vault.getAbstractFileByPath(context.sourcePath);
  return file instanceof TFile ? (await app.vault.cachedRead(file)).split("\n") : [];
}

const trim = (text: string) => text.replace(/\n$/, "");

function apply(code: HTMLElement, meta: Meta) {
  const pre = code.parentElement;
  if (!pre) return;
  if (meta.title) {
    pre.classList.add("botre-code-title");
    pre.dataset.title = meta.title;
  }
  const lines = splitLines(code);
  lines.forEach((line, i) => {
    const mark = meta.lines.get(i + 1);
    if (mark) line.classList.add(`botre-code-${mark}`);
    if (meta.firstNumber !== undefined) {
      line.classList.add("botre-code-numbered");
      line.dataset.line = String(meta.firstNumber + i);
    }
    markWords(line, findWords(line.textContent, meta.words));
  });
  code.replaceChildren(...lines);
}

/** Copies colored code into one element per line, keeping tokens that span several lines. */
function splitLines(code: HTMLElement) {
  function shallowCopy(element: Element) {
    const clone = element.cloneNode(false);
    if (!(clone instanceof Element)) throw new Error("Expected a token element");
    return clone;
  }
  const lines: HTMLElement[] = [];
  const open: Element[] = [];
  let target: Element;
  const newLine = () => {
    const line = document.createElement("span");
    line.className = "botre-code-line";
    lines.push(line);
    target = line;
    for (const parent of open) target = target.appendChild(shallowCopy(parent));
  };
  const copy = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      (node.textContent ?? "").split("\n").forEach((text, i) => {
        if (i) {
          // The line break stays in the text, so that copying the code keeps its lines.
          lines[lines.length - 1].append("\n");
          newLine();
        }
        if (text) target.append(text);
      });
      return;
    }
    if (!(node instanceof Element)) return;
    const outer = target;
    const before = lines.length;
    target = target.appendChild(shallowCopy(node));
    open.push(node);
    node.childNodes.forEach(copy);
    open.pop();
    if (lines.length === before) target = outer;
    else target = open.reduce<Element>((at) => at.lastElementChild ?? at, lines[lines.length - 1]);
  };
  newLine();
  code.childNodes.forEach(copy);
  if (lines.length > 1 && !lines[lines.length - 1].textContent) lines.pop();
  return lines;
}

function markWords(line: HTMLElement, words: [number, number][]) {
  if (!words.length) return;
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  const nodes: [Text, number][] = [];
  let length = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!(node instanceof Text)) continue;
    nodes.push([node, length]);
    length += node.length;
  }
  for (const [node, start] of nodes)
    for (const [from, to] of [...words].reverse()) {
      const a = Math.max(0, from - start);
      const b = Math.min(node.length, to - start);
      if (a >= b) continue;
      const range = document.createRange();
      range.setStart(node, a);
      range.setEnd(node, b);
      const mark = document.createElement("span");
      mark.className = "botre-code-word";
      range.surroundContents(mark);
    }
}
