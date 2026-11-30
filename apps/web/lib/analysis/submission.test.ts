import { describe, expect, it } from "vitest";
import { MATE_BASE, moveClassFromCode } from "@chessos/core";
import { replayPgn } from "./positions";
import { analysisSubmissionSchema, legalPvPrefix, validateSubmission } from "./submission";

// 1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6?? 4. Qxf7#
const game = replayPgn("1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0").positions;
const best = ["e2e4", "e7e5", "g1f3", "g7g6", "d2d4", "d8e7", "h5f7", null];
const evals = [30, 25, 30, -50, -40, 0, MATE_BASE - 1, 0];

describe("validateSubmission", () => {
  it("accepts a consistent submission and recomputes classes server-side", () => {
    const r = validateSubmission(game, { evals, bestMoves: best });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // the final (checkmate) eval is overridden by the server, whatever the client sent
    expect(r.value.evals.at(-1)).toBe(MATE_BASE);
    expect(r.value.bestMoves.at(-1)).toBeNull();
    expect(r.value.classes).toHaveLength(7);
    expect(moveClassFromCode(r.value.classes[5]!)).toBe("blunder"); // 3...Nf6??
    expect(moveClassFromCode(r.value.classes[6]!)).toBe("best"); // 4.Qxf7#
    expect(r.value.critical[0]!.ply).toBe(6);
    expect(r.value.critical[0]!.best).toBe("d8e7");
  });

  it("detects the opening book server-side: book plies are classed 'book' and not scored", () => {
    const r = validateSubmission(game, { evals, bestMoves: best });
    if (!r.ok) throw new Error(r.message);
    // 1.e4 e5 2.Qh5 is in the book (Wayward Queen Attack); 2...Nc6 leaves it.
    expect(r.value.bookPlies).toBe(3);
    expect(r.value.opening).toEqual({ eco: "C20", name: "King's Pawn Game: Wayward Queen Attack" });
    expect(r.value.classes.slice(0, 3).map((c) => moveClassFromCode(c))).toEqual(["book", "book", "book"]);
    expect(moveClassFromCode(r.value.classes[3]!)).not.toBe("book");
    expect(r.value.report.white.counts.book).toBe(2);
    expect(r.value.report.white.moves).toBe(2); // Bc4, Qxf7#
  });

  it("finds no book in a game from a custom start position", () => {
    const custom = replayPgn('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n\n1. e4 Kd7 *').positions;
    const r = validateSubmission(custom, { evals: [300, 300, 300], bestMoves: ["e2e4", "e8d7", "e1d2"] });
    if (!r.ok) throw new Error(r.message);
    expect(r.value.bookPlies).toBe(0);
    expect(r.value.opening).toBeNull();
  });

  it("rejects wrong lengths", () => {
    expect(validateSubmission(game, { evals: evals.slice(1), bestMoves: best }).ok).toBe(false);
  });

  it("rejects an illegal best move", () => {
    const bad = [...best];
    bad[2] = "e1e3";
    expect(validateSubmission(game, { evals, bestMoves: bad })).toEqual({
      ok: false,
      message: "illegal best move at position 2",
    });
  });

  it("rejects a missing best move on a non-terminal position", () => {
    const bad = [...best];
    bad[0] = null;
    expect(validateSubmission(game, { evals, bestMoves: bad }).ok).toBe(false);
  });

  it("rejects evals in the gap between cp and mate encodings, and fake on-board mates", () => {
    expect(validateSubmission(game, { evals: evals.map((e, i) => (i === 1 ? 20000 : e)), bestMoves: best }).ok).toBe(
      false,
    );
    expect(validateSubmission(game, { evals: evals.map((e, i) => (i === 1 ? MATE_BASE : e)), bestMoves: best }).ok).toBe(
      false,
    );
  });

  it("keeps only the legal prefix of a critical PV", () => {
    expect(legalPvPrefix(game[5]!.fen, ["d8e7", "g1f3", "a1a8"])).toEqual(["d8e7", "g1f3"]);
  });
});

describe("analysisSubmissionSchema", () => {
  const base = {
    gameId: "6f1c1d5e-3b1a-4c55-9a51-0d6c7f3b2a10",
    engineId: "sf19-lite-single",
    depth: 12,
    evals: [0],
    bestMoves: ["e2e4"],
  };
  it("accepts allowed engine ids and depths", () => {
    expect(analysisSubmissionSchema.safeParse(base).success).toBe(true);
  });
  it("rejects unknown engines, depths and malformed moves", () => {
    expect(analysisSubmissionSchema.safeParse({ ...base, engineId: "sf-fake" }).success).toBe(false);
    expect(analysisSubmissionSchema.safeParse({ ...base, depth: 30 }).success).toBe(false);
    expect(analysisSubmissionSchema.safeParse({ ...base, bestMoves: ["e2e9"] }).success).toBe(false);
    expect(analysisSubmissionSchema.safeParse({ ...base, evals: [40000] }).success).toBe(false);
  });
});
