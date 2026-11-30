import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { MATE_BASE, analyseGame } from "./analysis";
import {
  DETECTOR_VERSION,
  type TacticEvent,
  createsFork,
  createsPinOrSkewer,
  detectTactics,
  isBackRankMate,
  isEndgame,
  uciMove,
  winsHangingPiece,
} from "./tactics";

/**
 * Builds a DetectInput from a start FEN and UCI moves. `evals` and `bestMoves` have one entry per
 * position. Every listed move is treated as non-best unless bestMoves says otherwise.
 */
function scenario(opts: { start?: string; moves: string[]; evals: number[]; bestMoves: (string | null)[]; side: "w" | "b" }) {
  const c = new Chess(opts.start);
  const fens = [c.fen()];
  for (const m of opts.moves) {
    c.move(uciMove(m));
    fens.push(c.fen());
  }
  const report = analyseGame({
    evals: opts.evals,
    bestMoves: opts.bestMoves,
    playedMoves: opts.moves,
    firstMover: fens[0]!.split(" ")[1] as "w" | "b",
  });
  return detectTactics({ fens, playedMoves: opts.moves, evals: opts.evals, bestMoves: opts.bestMoves, plies: report.plies, side: opts.side });
}

const motifs = (events: TacticEvent[]) => events.map((e) => `${e.motif}:${e.role}@${e.ply}`);

describe("detectTactics", () => {
  it("hanging piece (allowed) + opening blunder: 3.Ng5?? hangs the knight to Qxg5", () => {
    const events = scenario({
      moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f3g5"],
      evals: [20, 30, 25, 30, 30, -350],
      bestMoves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "d8g5"],
      side: "w",
    });
    expect(motifs(events)).toEqual(["hanging_piece:allowed@5", "opening_blunder:allowed@5"]);
    expect(events[0]!.evalSwing).toBeGreaterThan(15);
  });

  it("missed mate: 4.d3 instead of Qxf7#", () => {
    const events = scenario({
      moves: ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "d2d3"],
      evals: [20, 30, 25, 40, 30, 60, MATE_BASE - 1, 150],
      bestMoves: ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g7g6", "h5f7", "f6h5"],
      side: "w",
    });
    expect(motifs(events)).toEqual(["missed_mate:missed@7", "opening_blunder:allowed@7"]);
  });

  it("allowed mate on the back rank + endgame blunder: Ra7?? allows Re1#", () => {
    const events = scenario({
      start: "4r1k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1",
      moves: ["a1a7"],
      evals: [0, -(MATE_BASE - 1)],
      bestMoves: ["a1a8", "e8e1"],
      side: "w",
    });
    expect(motifs(events)).toEqual(["allowed_mate:allowed@1", "back_rank:allowed@1", "endgame_blunder:allowed@1"]);
  });

  it("allowed fork: Ke1?? walks into Nc2+", () => {
    const events = scenario({
      start: "4k3/8/8/8/1n6/8/4K3/R7 w - - 0 1",
      moves: ["e2e1"],
      evals: [0, -500],
      bestMoves: ["a1a8", "b4c2"],
      side: "w",
    });
    expect(motifs(events)).toEqual(["fork_or_double_attack:allowed@1", "endgame_blunder:allowed@1"]);
  });

  it("allowed pin: h3?? lets ...Bb4 pin the knight to the king", () => {
    const events = scenario({
      start: "4kb2/8/8/8/8/8/3N3P/4K3 w - - 0 1",
      moves: ["h2h3"],
      evals: [0, -250],
      bestMoves: ["d2e4", "f8b4"],
      side: "w",
    });
    expect(motifs(events)[0]).toBe("pin_or_skewer:allowed@1");
  });

  it("missed win when a winning position is thrown away without a tactical motif", () => {
    const events = scenario({
      start: "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1",
      moves: ["e1d1"],
      evals: [600, 0],
      bestMoves: ["e1d2", "e8d7"],
      side: "w",
    });
    expect(motifs(events)).toEqual(["missed_win:missed@1", "endgame_blunder:allowed@1"]);
  });

  it("ignores the opponent's mistakes and the user's good moves", () => {
    const blackBlunder = scenario({
      moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f3g5"],
      evals: [20, 30, 25, 30, 30, -350],
      bestMoves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "d8g5"],
      side: "b",
    });
    expect(blackBlunder).toEqual([]);
    const quiet = scenario({ moves: ["e2e4", "e7e5"], evals: [20, 25, 25], bestMoves: ["e2e4", "e7e5", "g1f3"], side: "w" });
    expect(quiet).toEqual([]);
  });
});

describe("detector building blocks", () => {
  it("winsHangingPiece: free piece yes, defended equal trade no, pawn no", () => {
    // White knight e5 undefended, black queen d6 can take it... only if adjacent diagonal: Qd6xe5.
    expect(winsHangingPiece("4k3/8/3q4/4N3/8/8/8/4K3 b - - 0 1", "d6e5")).toBe(true);
    // Knight defended by a pawn, captured by a knight: equal trade.
    expect(winsHangingPiece("4k3/8/2n5/4N3/3P4/8/8/4K3 b - - 0 1", "c6e5")).toBe(false);
    // Pawn capture of a pawn: below the 3-point threshold.
    expect(winsHangingPiece("4k3/8/3p4/4P3/8/8/8/4K3 b - - 0 1", "d6e5")).toBe(false);
  });

  it("createsFork: a knight hitting king + rook; not a lone attack", () => {
    expect(createsFork("4k3/8/8/8/1n6/8/8/R3K3 b - - 0 1", "b4c2")).toBe(true);
    expect(createsFork("4k3/8/8/8/1n6/8/8/4K3 b - - 0 1", "b4c2")).toBe(false);
  });

  it("createsPinOrSkewer: pin to the king, skewer of king to rook", () => {
    expect(createsPinOrSkewer("4kb2/8/8/8/8/8/3N4/4K3 b - - 0 1", "f8b4")).toBe(true);
    // Rook check on the e-file with a rook behind the king: skewer.
    expect(createsPinOrSkewer("4r3/8/8/4k3/8/8/8/R5K1 w - - 0 1", "a1e1")).toBe(true);
    expect(createsPinOrSkewer("4k3/8/8/8/8/8/8/R5K1 w - - 0 1", "a1a7")).toBe(false);
  });

  it("isBackRankMate / isEndgame", () => {
    expect(isBackRankMate("4r1k1/5ppp/8/8/8/8/R4PPP/6K1 b - - 0 1", "e8e1")).toBe(true);
    expect(isBackRankMate("4r1k1/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 1", "e8e1")).toBe(false); // Rxe1
    expect(isEndgame("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1")).toBe(true);
    expect(isEndgame(new Chess().fen())).toBe(false);
  });
});

describe("detectTactics v2: found", () => {
  it("found fork: the user plays Nc7+ themselves", () => {
    const events = scenario({ start: "r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", moves: ["b5c7"], evals: [300, 500], bestMoves: ["b5c7", "e8d7"], side: "w" });
    expect(motifs(events)).toEqual(["fork_or_double_attack:found@1"]);
  });

  it("found mate on the back rank", () => {
    const events = scenario({ start: "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", moves: ["a1a8"], evals: [MATE_BASE - 1, MATE_BASE], bestMoves: ["a1a8", null], side: "w" });
    expect(motifs(events)).toEqual(["missed_mate:found@1", "back_rank:found@1"]);
  });

  it("found hanging piece only when punishing the opponent's blunder, not on a plain recapture", () => {
    // 1...Qd5?? 2.Rxd5: the queen was hung, White takes it.
    const punish = scenario({
      start: "4k3/8/8/q7/8/8/8/3RK3 b - - 0 1",
      moves: ["a5d5", "d1d5"],
      evals: [0, 900, 900],
      bestMoves: ["a5a1", "d1d5", "e8e7"],
      side: "w",
    });
    expect(motifs(punish)).toEqual(["hanging_piece:found@2"]);
    expect(punish[0]!.evalSwing).toBeGreaterThan(30);
    // 1...Rxd5 2.exd5 takes back a rook for a rook: a plain trade, never a hanging piece.
    const trade = scenario({
      start: "4k3/8/8/r2R4/4P3/8/8/4K3 b - - 0 1",
      moves: ["a5d5", "e4d5"],
      evals: [-200, 600, 600],
      bestMoves: ["a5e1", "e4d5", "e8e7"],
      side: "w",
    });
    expect(motifs(trade)).toEqual([]);
    // 1...Qxd5?? 2.exd5: the queen grabbed a (defended) rook and is taken: the opponent lost more
    // than it won, so this IS a hanging piece (Lichess rule: only equal-or-better recaptures are trades).
    const greedy = scenario({
      start: "4k3/8/8/q2R4/4P3/8/8/4K3 b - - 0 1",
      moves: ["a5d5", "e4d5"],
      evals: [-200, 600, 600],
      bestMoves: ["a5e1", "e4d5", "e8e7"],
      side: "w",
    });
    expect(motifs(greedy)).toEqual(["hanging_piece:found@2"]);
  });

  it("no found event for a fork that doesn't leave the user clearly better", () => {
    const events = scenario({ start: "r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", moves: ["b5c7"], evals: [-300, -300], bestMoves: ["b5c7", "e8d7"], side: "w" });
    expect(events).toEqual([]);
  });

  it("the detector version is 2", () => {
    expect(DETECTOR_VERSION).toBe(2);
  });
});
