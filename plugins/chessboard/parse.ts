import { Chess, type Move } from "chess.js";

export const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export interface Step {
  fen: string;
  label: string;
  san?: string;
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
      const prefix = moveNumber(game);
      try {
        block.steps.push(toStep(game.move(san), prefix));
      } catch {
        throw new Error(`${prefix} ${san} is not a legal move`);
      }
    }
  }
  return block;
}

const moveNumber = (game: Chess) => game.moveNumber() + (game.turn() === "w" ? "." : "…");
const toStep = (move: Move, prefix: string): Step => ({
  fen: move.after,
  label: `${prefix} ${move.san}`,
  san: move.san,
  from: move.from,
  to: move.to,
});

// Notes also show bare positions, such as one without kings, which chess.js would otherwise refuse.
const load = (fen: string) => new Chess(fen, { skipValidation: true });

/** The squares each piece may move to. Empty for a position that cannot be played. */
export function legalMoves(fen: string): Map<string, Set<string>> {
  const moves = new Map<string, Set<string>>();
  try {
    for (const { from, to } of load(fen).moves({ verbose: true }))
      moves.set(from, (moves.get(from) ?? new Set()).add(to));
  } catch {
    moves.clear();
  }
  return moves;
}

/** Plays a legal move. A pawn that reaches the last rank becomes a queen. */
export function playMove(fen: string, from: string, to: string): Step {
  const game = load(fen);
  const prefix = moveNumber(game);
  return toStep(game.move({ from, to, promotion: "q" }), prefix);
}
