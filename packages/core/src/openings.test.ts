import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { analyseGame, moveClassCode } from "./analysis";
import { BOOK_LINES, MAX_BOOK_PLIES, START_FEN, buildBook, detectBook } from "./openings";

/** FEN after each ply of a SAN list (index 0 = start). */
function fensOf(sans: string[], start?: string): string[] {
  const c = new Chess(start);
  return [c.fen(), ...sans.map((s) => (c.move(s), c.fen()))];
}

describe("opening book data", () => {
  it("replays every line legally, within the ply cap, with valid ECO codes", () => {
    expect(() => buildBook()).not.toThrow();
    for (const [eco, name, moves] of BOOK_LINES) {
      expect(eco, name).toMatch(/^[A-E]\d\d$/);
      expect(moves.split(" ").length, name).toBeLessThanOrEqual(MAX_BOOK_PLIES);
    }
    expect(BOOK_LINES.length).toBeGreaterThan(100);
  });

  it("rejects an illegal line", () => {
    expect(() => buildBook([["C20", "Broken", "e4 e4"]])).toThrow(/illegal book move/);
  });
});

describe("detectBook", () => {
  it("counts the contiguous leading book plies and names the deepest book position", () => {
    const r = detectBook(fensOf(["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "h3", "Nf6"]));
    expect(r.bookPlies).toBe(6);
    expect(r.opening).toEqual({ eco: "C50", name: "Italian Game: Giuoco Piano" });
  });

  it("stops at the first non-book move even if a later position is in the book", () => {
    // 1.e4 a6?! leaves the book; nothing after it counts.
    const r = detectBook(fensOf(["e4", "a6", "d4", "e5"]));
    expect(r.bookPlies).toBe(1);
    expect(r.opening?.name).toBe("King's Pawn Opening");
  });

  it("recognises transpositions by position", () => {
    const r = detectBook(fensOf(["Nf3", "d5", "d4"]));
    expect(r.bookPlies).toBe(3);
    expect(r.opening).toEqual({ eco: "D02", name: "Queen's Pawn Game: Zukertort Variation" });
  });

  it("lets intermediate positions inherit the opening name", () => {
    // After 1.e4 c5 2.Nf3 d6 3.d4 cxd4: no line ends here, so it inherits "Sicilian Defense: Modern Variations".
    const r = detectBook(fensOf(["e4", "c5", "Nf3", "d6", "d4", "cxd4"]));
    expect(r.bookPlies).toBe(6);
    expect(r.opening?.eco).toBe("B50");
  });

  it("has no book for an off-book first move, an empty game or a custom start position", () => {
    expect(detectBook(fensOf(["a3", "e5"]))).toEqual({ bookPlies: 0, opening: null });
    expect(detectBook([])).toEqual({ bookPlies: 0, opening: null });
    expect(detectBook([START_FEN])).toEqual({ bookPlies: 0, opening: null });
    const custom = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1";
    expect(detectBook(fensOf(["e4"], custom)).bookPlies).toBe(0);
  });

  it("caps the book at MAX_BOOK_PLIES", () => {
    const marshall = BOOK_LINES.find(([eco]) => eco === "C89")![2].split(" ");
    const r = detectBook(fensOf([...marshall, "exd5"]));
    expect(r.bookPlies).toBe(16);
    expect(r.opening?.name).toBe("Ruy Lopez: Marshall Attack");
  });

  it("feeds analyseGame: book plies become class 'book' and are not scored", () => {
    const sans = ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "h3", "Nf6"];
    const { bookPlies } = detectBook(fensOf(sans));
    const evals = [20, 25, 20, 30, 25, 30, 30, 10, 20];
    const r = analyseGame({ evals, bestMoves: Array(9).fill(null), playedMoves: Array(8).fill("a2a3"), firstMover: "w", bookPlies });
    const classes = r.plies.map((p) => moveClassCode(p.cls));
    expect(classes.slice(0, 6)).toEqual(Array(6).fill(moveClassCode("book")));
    expect(classes[6]).not.toBe(moveClassCode("book"));
    expect(r.white.moves).toBe(1);
    expect(r.white.counts.book).toBe(3);
  });
});
