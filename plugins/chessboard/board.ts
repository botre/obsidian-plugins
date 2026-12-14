import sprite from "cm-chessboard/assets/pieces/standard.svg";
import { legalMoves, parseBlock, playMove, type Step } from "./parse";

const NS = "http://www.w3.org/2000/svg";
const PLAY = '<path d="m6 4 14 8-14 8Z"/>';
const PAUSE = '<path d="M8 5v14M16 5v14"/>';
const PACE = 900;
let pieces: Document | undefined;

const svg = <K extends keyof SVGElementTagNameMap>(
  name: K,
  attrs: Record<string, string | number>,
  parent?: Element,
) => {
  const el = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent?.append(el);
  return el;
};

const icon = (path: string) =>
  `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;

export function mountBoard(el: HTMLElement, source: string) {
  const sprites = (pieces ??= new DOMParser().parseFromString(sprite, "image/svg+xml"));
  const block = parseBlock(source);
  let line = block.steps;
  let at = line.length - 1;
  let flipped = block.flipped;
  let picked: string | undefined;
  let dragged: Element | undefined;
  let legal = new Map<string, Set<string>>();
  let timer: number | undefined;

  const root = document.createElement("div");
  root.className = "botre-chess";
  root.tabIndex = 0;
  const main = document.createElement("div");
  main.className = "botre-chess-main";
  const board = svg("svg", { viewBox: "0 0 320 320", role: "img" }, main);
  const list = document.createElement("div");
  list.className = "botre-chess-moves";
  root.append(main, list);
  const bar = document.createElement("div");
  bar.className = "botre-chess-bar";
  main.append(bar);

  const button = (label: string, path: string, action: () => void) => {
    const b = document.createElement("button");
    b.className = "clickable-icon";
    b.setAttribute("aria-label", label);
    b.innerHTML = icon(path);
    b.onclick = () => {
      action();
      // A button that just got disabled or hidden drops the focus, and the arrow keys with it.
      if (b.disabled || b.hidden) root.focus({ preventScroll: true });
    };
    bar.append(b);
    return b;
  };
  const go = (to: number) => {
    at = Math.max(0, Math.min(line.length - 1, to));
    picked = dragged = undefined;
    draw();
  };
  const pause = () => {
    window.clearInterval(timer);
    timer = undefined;
    playButton.innerHTML = icon(PLAY);
    playButton.setAttribute("aria-label", "Play through");
  };
  const step = (to: number) => {
    pause();
    go(to);
  };
  const back = [
    button("First move", '<path d="m11 17-5-5 5-5M18 17l-5-5 5-5"/>', () => step(0)),
    button("Previous move", '<path d="m15 18-6-6 6-6"/>', () => step(at - 1)),
  ];
  const playButton = button("Play through", PLAY, () => {
    if (timer !== undefined) return pause();
    if (at === line.length - 1) go(0);
    playButton.innerHTML = icon(PAUSE);
    playButton.setAttribute("aria-label", "Pause");
    timer = window.setInterval(() => {
      go(at + 1);
      if (at === line.length - 1) pause();
    }, PACE);
  });
  const forward = [
    button("Next move", '<path d="m9 18 6-6-6-6"/>', () => step(at + 1)),
    button("Last move", '<path d="m6 17 5-5-5-5M13 17l5-5-5-5"/>', () => step(Infinity)),
  ];
  const reset = button("Back to the note", '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/>', () => {
    line = block.steps;
    step(Infinity);
  });
  const spacer = document.createElement("span");
  spacer.className = "botre-chess-spacer";
  bar.append(spacer);
  button("Flip board", '<path d="m3 16 4 4 4-4M7 20V4M21 8l-4-4-4 4M17 4v16"/>', () => {
    flipped = !flipped;
    draw();
  }).classList.add("botre-chess-tool");
  const copy = button(
    "Copy FEN",
    '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h10"/>',
    async () => {
      await navigator.clipboard.writeText(line[at].fen);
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
    if (to === undefined || line.length === 1) return;
    e.preventDefault();
    e.stopPropagation();
    step(to);
  });

  const xy = (square: string) => {
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]) - 1;
    return flipped ? [(7 - file) * 40, rank * 40] : [file * 40, (7 - rank) * 40];
  };

  const squareAt = (e: PointerEvent) => {
    const box = board.getBoundingClientRect();
    const column = Math.floor(((e.clientX - box.left) / box.width) * 8);
    const row = Math.floor(((e.clientY - box.top) / box.height) * 8);
    if (column < 0 || column > 7 || row < 0 || row > 7) return undefined;
    return flipped ? "hgfedcba"[column] + (row + 1) : "abcdefgh"[column] + (8 - row);
  };
  const move = (from: string, to: string) => {
    const next = line[at + 1];
    // A move that differs from the note starts a line of its own. Nothing is saved.
    if (next?.from !== from || next.to !== to)
      line = [...line.slice(0, at + 1), playMove(line[at].fen, from, to)];
    step(at + 1);
  };
  board.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const square = squareAt(e);
    if (!square) return;
    pause();
    if (picked && legal.get(picked)?.has(square)) return move(picked, square);
    picked = legal.has(square) && square !== picked ? square : undefined;
    draw();
    if (!picked) return;
    dragged = board.querySelector(`[data-square="${picked}"]`) ?? undefined;
    if (dragged) board.append(dragged);
    board.setPointerCapture(e.pointerId);
  });
  board.addEventListener("pointermove", (e) => {
    if (!dragged) return;
    const box = board.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * 320 - 20;
    const y = ((e.clientY - box.top) / box.height) * 320 - 20;
    dragged.setAttribute("transform", `translate(${x} ${y})`);
  });
  board.addEventListener("pointerup", (e) => {
    if (!dragged || !picked) return;
    dragged = undefined;
    const square = squareAt(e);
    if (square && legal.get(picked)?.has(square)) move(picked, square);
    else draw();
  });
  board.addEventListener("pointercancel", () => {
    picked = dragged = undefined;
    draw();
  });

  function drawMoves() {
    list.hidden = line.length === 1;
    const cell = (text: string) => {
      const span = document.createElement("span");
      span.textContent = text;
      return span;
    };
    list.replaceChildren(
      ...line.slice(1).flatMap((step, i) => {
        const [, turn, , , , next] = step.fen.split(" ");
        const byWhite = turn === "b";
        const item = document.createElement("button");
        item.textContent = step.san ?? "";
        if (i + 1 === at) item.setAttribute("aria-current", "step");
        item.onclick = () => {
          pause();
          go(i + 1);
          // Drawing replaced the button, so the board keeps the focus for the arrow keys.
          root.focus({ preventScroll: true });
        };
        if (byWhite) return [cell(`${next}.`), item];
        return i === 0 ? [cell(`${Number(next) - 1}.`), cell("…"), item] : [item];
      }),
    );
    showCurrent();
  }

  /** Scrolls the list, and not the note, to the current move. */
  function showCurrent() {
    const current = list.querySelector<HTMLElement>("[aria-current]");
    if (!current) list.scrollTop = 0;
    else if (current.offsetTop < list.scrollTop) list.scrollTop = current.offsetTop;
    else if (current.offsetTop + current.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = current.offsetTop + current.offsetHeight - list.clientHeight;
  }

  function draw() {
    const step: Step = line[at];
    const isNote = line === block.steps;
    legal = legalMoves(step.fen);
    board.replaceChildren();
    board.setAttribute("aria-label", `Chess position ${step.fen}`);
    for (let r = 0; r < 8; r++)
      for (let f = 0; f < 8; f++) {
        const name = "abcdefgh"[f] + (r + 1);
        const [x, y] = xy(name);
        const dark = (r + f) % 2 === 0;
        svg("rect", { x, y, width: 40, height: 40, class: dark ? "dark" : "light" }, board);
        if (isNote && block.highlights.includes(name))
          svg("rect", { x, y, width: 40, height: 40, class: "mark" }, board);
        if (name === step.from || name === step.to)
          svg("rect", { x, y, width: 40, height: 40, class: "last" }, board);
        if (name === picked) svg("rect", { x, y, width: 40, height: 40, class: "picked" }, board);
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
          const square = "abcdefgh"[file++] + (8 - i);
          const [x, y] = xy(square);
          const id = (c === c.toUpperCase() ? "w" : "b") + c.toLowerCase();
          const g = svg("g", { transform: `translate(${x} ${y})`, "data-square": square }, board);
          if (legal.has(square)) g.classList.add("movable");
          const piece = sprites.getElementById(id);
          if (piece) g.append(document.importNode(piece, true));
        }
      });
    for (const [from, to] of isNote ? block.arrows : []) {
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
    for (const square of (picked && legal.get(picked)) || []) {
      const [x, y] = xy(square);
      svg("circle", { cx: x + 20, cy: y + 20, r: 6, class: "target" }, board);
    }
    const hasMoves = line.length > 1;
    for (const b of [...back, playButton, ...forward]) b.hidden = !hasMoves;
    reset.hidden = isNote;
    back.forEach((b) => (b.disabled = at === 0));
    forward.forEach((b) => (b.disabled = at === line.length - 1));
    drawMoves();
  }
  draw();
  el.append(root);
  // The note attaches and detaches the board as it scrolls, which resets the list.
  const shown = new IntersectionObserver(([entry]) => entry.isIntersecting && showCurrent());
  shown.observe(list);
  return () => {
    pause();
    shown.disconnect();
  };
}
