import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { MATE_BASE, analyseGame } from "./analysis";
import { extractPuzzles, legalLine } from "./puzzles";
import { detectTactics, uciMove } from "./tactics";

function game(opts: { start?: string; moves: string[]; evals: number[]; bestMoves: (string | null)[]; pvs?: (string[] | null)[]; side: "w" | "b" }) {
  const c = new Chess(opts.start);
  const fens = [c.fen()];
  for (const m of opts.moves) {
    c.move(uciMove(m));
    fens.push(c.fen());
  }
  const report = analyseGame({ evals: opts.evals, bestMoves: opts.bestMoves, playedMoves: opts.moves, firstMover: fens[0]!.split(" ")[1] as "w" | "b" });
  const base = { fens, playedMoves: opts.moves, evals: opts.evals, bestMoves: opts.bestMoves, plies: report.plies, side: opts.side };
  const events = detectTactics(base);
  return { fens, puzzles: extractPuzzles({ ...base, pvs: opts.pvs, events }) };
}

describe("extractPuzzles", () => {
  // 1.e4 e5 2.Nf3 Nc6 3.Ng5?? (user = White) — best was Bc4; Black can win the knight with ...Qxg5.
  const hung = {
    moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f3g5"],
    evals: [20, 30, 25, 30, 30, -350],
    bestMoves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "d8g5"],
    side: "w" as const,
  };

  it("makes a puzzle from a blunder, starting one ply earlier with the opponent's setup move", () => {
    const { fens, puzzles } = game({ ...hung, pvs: [null, null, null, null, ["f1c4", "g8f6", "d2d3", "f8c5"], null] });
    expect(puzzles).toHaveLength(1);
    const p = puzzles[0]!;
    expect(p).toMatchObject({ ply: 5, setupMove: "b8c6", playedMove: "f3g5", motif: "hanging_piece" });
    expect(p.fen).toBe(fens[3]);
    // PV trimmed to 3 plies (user, opponent, user)
    expect(p.solution).toEqual(["f1c4", "g8f6", "d2d3"]);
    expect(p.winSwing).toBeGreaterThan(15);
  });

  it("falls back to the single best move when no PV is stored, and ignores a PV that doesn't start with it", () => {
    expect(game(hung).puzzles[0]!.solution).toEqual(["f1c4"]);
    expect(game({ ...hung, pvs: [null, null, null, null, ["d2d4", "e5d4"], null] }).puzzles[0]!.solution).toEqual(["f1c4"]);
  });

  it("cuts an illegal PV at the first illegal move and always ends on the user's move", () => {
    const { puzzles } = game({ ...hung, pvs: [null, null, null, null, ["f1c4", "g8f6", "a1a8"], null] });
    expect(puzzles[0]!.solution).toEqual(["f1c4"]);
  });

  it("keeps up to 5 plies for a missed forced mate", () => {
    // White to move has Qxf7# — 1-ply mate; the line can't be longer than the PV.
    const { puzzles } = game({
      moves: ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "d2d3"],
      evals: [20, 30, 25, 40, 30, 60, MATE_BASE - 1, 150],
      bestMoves: ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g7g6", "h5f7", "f6h5"],
      side: "w",
    });
    expect(puzzles).toHaveLength(1);
    expect(puzzles[0]).toMatchObject({ ply: 7, solution: ["h5f7"], motif: "missed_mate", setupMove: "g8f6" });
  });

  it("skips the opponent's mistakes, small swings, inaccuracies and illegal best moves", () => {
    expect(game({ ...hung, side: "b" }).puzzles).toEqual([]);
    expect(game({ ...hung, evals: [20, 30, 25, 30, 30, -60] }).puzzles).toEqual([]); // not a mistake
    const bad = game({ ...hung, bestMoves: ["e2e4", "e7e5", "g1f3", "b8c6", "a1a8", "d8g5"] });
    expect(bad.puzzles).toEqual([]);
  });

  it("starts at the user's own position when the user made the first move of the game", () => {
    const { puzzles } = game({ start: "4k3/8/8/8/8/8/3PP3/4K3 w - - 0 1", moves: ["e1f1"], evals: [800, 0], bestMoves: ["e2e4", "e8d7"], side: "w" });
    expect(puzzles[0]).toMatchObject({ ply: 1, setupMove: null, fen: "4k3/8/8/8/8/8/3PP3/4K3 w - - 0 1", solution: ["e2e4"] });
  });

  it("legalLine returns the legal prefix", () => {
    expect(legalLine(new Chess().fen(), ["e2e4", "e7e5", "e1e3"])).toEqual(["e2e4", "e7e5"]);
  });
});
