import { describe, expect, it } from "vitest";
import { boardFromFen, createsFork, createsPinOrSkewer, see, seeOnSquare, winsHangingPiece } from "./tactics";

const sq = (n: string) => (n.charCodeAt(1) - 49) * 8 + (n.charCodeAt(0) - 97);

describe("static exchange evaluation", () => {
  it("wins the whole piece when it is undefended", () => {
    expect(see("4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1", "d1d5")).toBe(320);
  });

  it("is an even trade when the victim is defended by an equal piece", () => {
    // Nxe5, ...Nxe5 (knight for knight)
    expect(see("4k3/8/2n5/4n3/8/5N2/8/4K3 w - - 0 1", "f3e5")).toBe(0);
  });

  it("loses material when a big piece takes a pawn defended by a cheaper piece", () => {
    // Qxd5?? exd5: queen for a pawn
    expect(see("4k3/8/4p3/3p4/8/8/8/3QK3 w - - 0 1", "d1d5")).toBe(100 - 900);
  });

  it("stops the exchange when continuing would lose (stand pat)", () => {
    // Rxd5 (+320), ...Rxd5 is answered by nothing: black recaptures rook (500) — white stopped? No: white started.
    // Rook takes knight defended by a rook: 320 - 500 = -180 for white.
    expect(see("3r2k1/8/8/3n4/8/8/8/3RK3 w - - 0 1", "d1d5")).toBe(-180);
  });

  it("counts x-ray attackers behind the first capturer (battery)", () => {
    // White Rd1 + Rd2 battery against a knight on d5 defended once by Rd8: R takes, R takes, R takes.
    // +320 (N) -500 (R) +500 (R) = +320.
    expect(see("3r2k1/8/8/3n4/8/8/3R4/3RK3 w - - 0 1", "d2d5")).toBe(320);
    // Without the second rook it is -180 (see the previous test).
  });

  it("lets a queen behind a bishop join on the diagonal (x-ray)", () => {
    // Bb3 x d5? No: Bc4xd5 with Qb3 behind on the same diagonal; d5 knight defended by a pawn e6.
    // B takes N (+320), pawn takes B (-330), Q takes pawn (+100), nothing else: 320 - 330 + 100 = 90.
    expect(see("6k1/8/4p3/3n4/2B5/1Q6/8/6K1 w - - 0 1", "c4d5")).toBe(90);
  });

  it("does not let the king recapture into an attacked square", () => {
    // Rxd7+: the king on e8 can't take back because the d1 rook also covers d7.
    expect(see("4k3/3n4/8/8/8/8/3R4/3RK3 w - - 0 1", "d2d7")).toBe(320);
    // With only one rook the king does recapture: 320 - 500 = -180.
    expect(see("4k3/3n4/8/8/8/8/3R4/4K3 w - - 0 1", "d2d7")).toBe(-180);
  });

  it("scores a quiet move into a guarded square as a loss", () => {
    expect(see("4k3/8/4p3/8/8/8/8/3QK3 w - - 0 1", "d1d5")).toBe(-900);
    expect(see("4k3/8/8/8/8/8/8/3QK3 w - - 0 1", "d1d5")).toBe(0);
  });

  it("seeOnSquare: what the attacker can win on a square (0 = nothing)", () => {
    const b = boardFromFen("4k3/8/4p3/3Q4/8/8/8/4K3 b - - 0 1");
    expect(seeOnSquare(b, sq("d5"), "b")).toBe(900);
    expect(seeOnSquare(b, sq("e1"), "b")).toBe(0); // own/unreachable
  });

  it("detectors use SEE: a defended piece taken by a cheaper defender is not 'hanging'", () => {
    // Rook takes a knight defended by a pawn: +320 -500 = -180 → not a hanging piece.
    expect(winsHangingPiece("4k3/8/2p5/3n4/8/8/8/3RK3 w - - 0 1", "d1d5")).toBe(false);
    // Same knight undefended: hanging.
    expect(winsHangingPiece("4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1", "d1d5")).toBe(true);
    // Queen captured by a rook even though defended: +900 -500 = +400 → counts.
    expect(winsHangingPiece("3r2k1/8/8/3q4/8/8/8/3RK3 w - - 0 1", "d1d5")).toBe(true);
  });

  it("a fork by a piece that is simply lost to a cheaper defender is not a fork", () => {
    // Nc7+ forks Ke8 and Ra8, but the knight is safe: fork.
    expect(createsFork("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", "b5c7")).toBe(true);
    // A black pawn on b8? Use a bishop on d8 covering c7: the knight is taken for free.
    expect(createsFork("r2bk3/8/8/1N6/8/8/8/4K3 w - - 0 1", "b5c7")).toBe(false);
  });

  it("a pin by a slider that can be captured profitably is not a pin", () => {
    expect(createsPinOrSkewer("4kb2/8/8/8/8/8/3N4/4K3 b - - 0 1", "f8b4")).toBe(true);
    // White pawn on a3 attacks b4: the pinning bishop is lost.
    expect(createsPinOrSkewer("4kb2/8/8/8/8/P7/3N4/4K3 b - - 0 1", "f8b4")).toBe(false);
  });
});
