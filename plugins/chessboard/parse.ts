import { Chess } from "chess.js";

export const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export interface Step {
  fen: string;
  label: string;
  from?: string;
  to?: string;
}

export interface Block {
  steps: Step[];
  flipped: boolean;
  arrows: [from: string, to: string][];
  highlights: string[];
}

export function parseBlock(source: string): Block {
  let fen = START;
  let moves = "";
  const block: Block = { steps: [], flipped: false, arrows: [], highlights: [] };
  for (const line of source.split("\n").map((l) => l.trim())) {
    if (!line) continue;
    const [, key, value] = /^([a-z]+):\s*(.*)$/i.exec(line) ?? [];
    if (key === "fen") fen = value;
    else if (key === "orientation") block.flipped = value === "black";
    else if (key === "moves") moves = value;
    else if (key === "arrows")
      block.arrows = [...value.matchAll(/([a-h][1-8])-?([a-h][1-8])/g)].map((m) => [m[1], m[2]]);
    else if (key === "highlights") block.highlights = value.match(/[a-h][1-8]/g) ?? [];
    else if (key) throw new Error(`Unknown setting "${key}"`);
    else if (line.includes("/")) fen = line;
  }
  const rows = fen.split(" ")[0].split("/");
  if (rows.length !== 8 || rows.some((r) => [...r].reduce((n, c) => n + (Number(c) || 1), 0) !== 8))
    throw new Error("The FEN position is not valid");
  block.steps.push({ fen, label: "Start" });
  const sans = moves
    .replace(/\{[^}]*\}/g, " ")
    .replace(/\d+\.+/g, " ")
    .split(/\s+/)
    .filter((m) => m && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(m));
  if (sans.length) {
    const game = new Chess(fen);
    for (const san of sans) {
      const number = game.moveNumber() + (game.turn() === "w" ? "." : "…");
      let move;
      try {
        move = game.move(san);
      } catch {
        throw new Error(`${number} ${san} is not a legal move`);
      }
      block.steps.push({ fen: game.fen(), label: `${number} ${move.san}`, from: move.from, to: move.to });
    }
  }
  return block;
}
