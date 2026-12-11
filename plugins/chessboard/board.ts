import sprite from "cm-chessboard/assets/pieces/standard.svg";
import { parseBlock } from "./parse";

const NS = "http://www.w3.org/2000/svg";
let pieces: Document | undefined;

const svg = (name: string, attrs: Record<string, string | number>, parent?: Element) => {
  const el = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent?.append(el);
  return el;
};

const icon = (path: string) =>
  `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;

export function mountBoard(el: HTMLElement, source: string) {
  pieces ??= new DOMParser().parseFromString(sprite, "image/svg+xml");
  const block = parseBlock(source);
  let at = block.steps.length - 1;
  let flipped = block.flipped;

  const root = document.createElement("div");
  root.className = "botre-chess";
  root.tabIndex = 0;
  const board = svg("svg", { viewBox: "0 0 320 320", role: "img" }, root);
  const bar = document.createElement("div");
  bar.className = "botre-chess-bar";
  root.append(bar);

  const button = (label: string, path: string, action: () => void) => {
    const b = document.createElement("button");
    b.className = "clickable-icon";
    b.setAttribute("aria-label", label);
    b.innerHTML = icon(path);
    b.onclick = action;
    bar.append(b);
    return b;
  };
  const go = (to: number) => {
    at = Math.max(0, Math.min(block.steps.length - 1, to));
    draw();
  };
  const caption = document.createElement("span");
  caption.className = "botre-chess-move";
  const hasMoves = block.steps.length > 1;
  const back: HTMLButtonElement[] = [];
  const forward: HTMLButtonElement[] = [];
  if (hasMoves) {
    back.push(button("First move", '<path d="m11 17-5-5 5-5M18 17l-5-5 5-5"/>', () => go(0)));
    back.push(button("Previous move", '<path d="m15 18-6-6 6-6"/>', () => go(at - 1)));
    forward.push(button("Next move", '<path d="m9 18 6-6-6-6"/>', () => go(at + 1)));
    forward.push(button("Last move", '<path d="m6 17 5-5-5-5M13 17l5-5-5-5"/>', () => go(Infinity)));
  }
  bar.append(caption);
  button("Flip board", '<path d="m3 16 4 4 4-4M7 20V4M21 8l-4-4-4 4M17 4v16"/>', () => {
    flipped = !flipped;
    draw();
  }).classList.add("botre-chess-tool");
  const copy = button(
    "Copy FEN",
    '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h10"/>',
    async () => {
      await navigator.clipboard.writeText(block.steps[at].fen);
      copy.innerHTML = icon('<path d="M20 6 9 17l-5-5"/>');
      setTimeout(
        () =>
          (copy.innerHTML = icon(
            '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h10"/>',
          )),
        1200,
      );
    },
  );
  copy.classList.add("botre-chess-tool");
  root.addEventListener("keydown", (e) => {
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: Infinity }[e.key];
    if (to === undefined || !hasMoves) return;
    e.preventDefault();
    e.stopPropagation();
    go(to);
  });

  const xy = (square: string) => {
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]) - 1;
    return flipped ? [(7 - file) * 40, rank * 40] : [file * 40, (7 - rank) * 40];
  };

  function draw() {
    const step = block.steps[at];
    board.replaceChildren();
    board.setAttribute("aria-label", `Chess position ${step.fen}`);
    for (let r = 0; r < 8; r++)
      for (let f = 0; f < 8; f++) {
        const name = "abcdefgh"[f] + (r + 1);
        const [x, y] = xy(name);
        const dark = (r + f) % 2 === 0;
        svg("rect", { x, y, width: 40, height: 40, class: dark ? "dark" : "light" }, board);
        if (block.highlights.includes(name))
          svg("rect", { x, y, width: 40, height: 40, class: "mark" }, board);
        if (name === step.from || name === step.to)
          svg("rect", { x, y, width: 40, height: 40, class: "last" }, board);
        const cls = "coord";
        if (x === 0) svg("text", { x: 2.5, y: y + 8.5, class: cls }, board).textContent = name[1];
        if (y === 280)
          svg("text", { x: x + 37.5, y: 317, class: cls, "text-anchor": "end" }, board).textContent = name[0];
      }
    step.fen
      .split(" ")[0]
      .split("/")
      .forEach((row, i) => {
        let file = 0;
        for (const c of row) {
          if (Number(c)) {
            file += Number(c);
            continue;
          }
          const [x, y] = xy("abcdefgh"[file++] + (8 - i));
          const id = (c === c.toUpperCase() ? "w" : "b") + c.toLowerCase();
          const g = svg("g", { transform: `translate(${x} ${y})` }, board);
          g.append(document.importNode(pieces!.getElementById(id)!, true));
        }
      });
    for (const [from, to] of block.arrows) {
      const [x1, y1] = xy(from).map((n) => n + 20);
      const [x2, y2] = xy(to).map((n) => n + 20);
      const length = Math.hypot(x2 - x1, y2 - y1);
      const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
      svg(
        "path",
        {
          class: "arrow",
          d: `M8-3.5H${length - 14}V-10L${length} 0 ${length - 14} 10V3.5H8Z`,
          transform: `translate(${x1} ${y1}) rotate(${angle})`,
        },
        board,
      );
    }
    caption.textContent = hasMoves ? step.label : "";
    back.forEach((b) => (b.disabled = at === 0));
    forward.forEach((b) => (b.disabled = at === block.steps.length - 1));
  }
  draw();
  el.append(root);
}
