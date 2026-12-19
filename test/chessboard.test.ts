import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { legalMoves, parseBlock, playMove } from "../plugins/chessboard/parse.ts";

describe("Chessboard", () => {
  test("a block reads its orientation, position and moves, and rejects bad ones", () => {
    const line = parseBlock("orientation: black\nmoves: 1. e4 c5 2. Nf3");
    assert.deepEqual(
      line.steps.map((s) => s.label),
      ["Start", "1. e4", "1… c5", "2. Nf3"],
    );
    assert.equal(line.flipped, true);
    assert.equal(parseBlock("8/8/8/8/8/8/8/K6k w - - 0 1").steps.length, 1);
    assert.throws(() => parseBlock("moves: 1. e5"), /not a legal move/);
    assert.throws(() => parseBlock("fen: 8/8"), /not valid/);
  });

  test("a move played on the board is checked and named", () => {
    const start = parseBlock("").steps[0].fen;
    assert.deepEqual([...(legalMoves(start).get("e2") ?? [])], ["e3", "e4"]);
    assert.equal(playMove(start, "e2", "e4").label, "1. e4");
    assert.equal(legalMoves("8/8/8/8/8/8/8/8 w - - 0 1").size, 0);
    assert.match(playMove("8/P6k/8/8/8/8/8/K7 w - - 0 1", "a7", "a8").san ?? "", /a8=Q/);
  });

  test("games read castling, captures, comments, results, arrows and highlights", () => {
    const last = (source: string) => {
      const step = parseBlock(source).steps.at(-1);
      assert.ok(step);
      return step;
    };
    const castled = last("moves: 1. e4 e5 2. Nf3 Nc6 {a comment} 3. Bb5 a6 4. O-O 1-0");
    assert.deepEqual([castled.label, castled.from, castled.to], ["4. O-O", "e1", "g1"]);
    assert.equal(
      last("moves: 1. e4 a6 2. e5 d5 3. exd6").fen.split(" ")[0],
      "rnbqkbnr/1pp1pppp/p2P4/8/8/8/PPPP1PPP/RNBQKBNR",
    );
    const black = last("fen: rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1\nmoves: 1... e5");
    assert.equal(black.label, "1… e5");
    const marks = parseBlock("arrows: e2e4 g1-f3\nhighlights: d4 d5");
    assert.deepEqual(
      [marks.arrows, marks.highlights],
      [
        [
          ["e2", "e4"],
          ["g1", "f3"],
        ],
        ["d4", "d5"],
      ],
    );
    assert.throws(() => parseBlock("colour: red"), /Unknown setting/);
  });

  test("a pinned piece may not move", () => {
    // The knight shields its king from the rook, so only the king may move.
    const pinned = legalMoves("4r2k/8/8/8/8/8/4N3/4K3 w - - 0 1");
    assert.equal(pinned.has("e2"), false);
    assert.equal(pinned.has("h8"), false);
    assert.deepEqual([...pinned.keys()], ["e1"]);
    assert.throws(() => playMove("4r2k/8/8/8/8/8/4N3/4K3 w - - 0 1", "e2", "c3"));
  });
});
