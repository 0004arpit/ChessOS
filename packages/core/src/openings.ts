/**
 * Small curated ECO opening book (~130 main lines, at most 16 plies each).
 *
 * Lines are SAN move lists from the standard start position. At first use they are replayed with
 * chess.js into a map from position key (board, side to move, castling: the first 3 FEN fields)
 * to the opening it belongs to, so transpositions (1.Nf3 d5 2.d4 = 1.d4 d5 2.Nf3) are recognised.
 * The en-passant field is left out on purpose: chess.js and other tools disagree on when to write it.
 */
import { Chess } from "chess.js";

export interface Opening {
  eco: string;
  name: string;
}

/** [ECO, name, SAN moves]. Every line must replay legally (enforced by a unit test). */
export const BOOK_LINES: readonly (readonly [string, string, string])[] = [
  // ---- flank and irregular first moves ----
  ["A00", "Polish Opening", "b4"],
  ["A00", "Grob Opening", "g4"],
  ["A01", "Nimzo-Larsen Attack", "b3"],
  ["A02", "Bird Opening", "f4"],
  ["A03", "Bird Opening: Dutch Variation", "f4 d5"],
  ["A04", "Zukertort Opening", "Nf3"],
  ["A05", "Zukertort Opening: Quiet System", "Nf3 Nf6"],
  ["A06", "Zukertort Opening", "Nf3 d5"],
  ["A07", "King's Indian Attack", "Nf3 d5 g3"],
  ["A09", "Réti Opening", "Nf3 d5 c4"],
  ["A10", "English Opening", "c4"],
  ["A13", "English Opening: Agincourt Defense", "c4 e6"],
  ["A15", "English Opening: Anglo-Indian Defense", "c4 Nf6"],
  ["A16", "English Opening: Anglo-Indian Defense", "c4 Nf6 Nc3"],
  ["A20", "English Opening: King's English Variation", "c4 e5"],
  ["A21", "English Opening: King's English Variation", "c4 e5 Nc3"],
  ["A22", "English Opening: King's English, Two Knights", "c4 e5 Nc3 Nf6"],
  ["A25", "English Opening: King's English, Closed", "c4 e5 Nc3 Nc6 g3"],
  ["A30", "English Opening: Symmetrical Variation", "c4 c5"],
  // ---- 1.d4 without 1...d5 ----
  ["A40", "Queen's Pawn Game", "d4"],
  ["A40", "Englund Gambit", "d4 e5"],
  ["A41", "Queen's Pawn Game: Modern Defense", "d4 g6"],
  ["A43", "Benoni Defense: Old Benoni", "d4 c5"],
  ["A45", "Indian Defense", "d4 Nf6"],
  ["A45", "Trompowsky Attack", "d4 Nf6 Bg5"],
  ["A46", "Indian Defense: Knights Variation", "d4 Nf6 Nf3"],
  ["A48", "London System", "d4 Nf6 Nf3 g6 Bf4"],
  ["A50", "Indian Defense: Normal Variation", "d4 Nf6 c4"],
  ["A51", "Indian Defense: Budapest Defense", "d4 Nf6 c4 e5"],
  ["A56", "Benoni Defense", "d4 Nf6 c4 c5"],
  ["A57", "Benko Gambit", "d4 Nf6 c4 c5 d5 b5"],
  ["A60", "Benoni Defense: Modern Variation", "d4 Nf6 c4 c5 d5 e6"],
  ["A80", "Dutch Defense", "d4 f5"],
  ["A82", "Dutch Defense: Staunton Gambit", "d4 f5 e4"],
  ["A87", "Dutch Defense: Leningrad Variation", "d4 f5 c4 Nf6 g3 g6 Bg2 Bg7 Nf3"],
  ["A90", "Dutch Defense: Classical Variation", "d4 f5 c4 Nf6 g3 e6 Bg2"],
  // ---- 1.e4, semi-open ----
  ["B00", "King's Pawn Opening", "e4"],
  ["B00", "Nimzowitsch Defense", "e4 Nc6"],
  ["B00", "Owen Defense", "e4 b6"],
  ["B01", "Scandinavian Defense", "e4 d5"],
  ["B01", "Scandinavian Defense: Mieses-Kotroc Variation", "e4 d5 exd5 Qxd5"],
  ["B01", "Scandinavian Defense: Main Line", "e4 d5 exd5 Qxd5 Nc3 Qa5"],
  ["B01", "Scandinavian Defense: Modern Variation", "e4 d5 exd5 Nf6"],
  ["B02", "Alekhine Defense", "e4 Nf6"],
  ["B03", "Alekhine Defense: Four Pawns Attack", "e4 Nf6 e5 Nd5 d4 d6 c4 Nb6 f4"],
  ["B04", "Alekhine Defense: Modern Variation", "e4 Nf6 e5 Nd5 d4 d6 Nf3"],
  ["B06", "Modern Defense", "e4 g6"],
  ["B06", "Modern Defense: Standard Line", "e4 g6 d4 Bg7 Nc3"],
  ["B07", "Pirc Defense", "e4 d6 d4 Nf6"],
  ["B08", "Pirc Defense: Classical Variation", "e4 d6 d4 Nf6 Nc3 g6 Nf3"],
  ["B09", "Pirc Defense: Austrian Attack", "e4 d6 d4 Nf6 Nc3 g6 f4"],
  ["B10", "Caro-Kann Defense", "e4 c6"],
  ["B11", "Caro-Kann Defense: Two Knights Attack", "e4 c6 Nc3 d5 Nf3"],
  ["B12", "Caro-Kann Defense: Advance Variation", "e4 c6 d4 d5 e5"],
  ["B12", "Caro-Kann Defense: Advance Variation, Main Line", "e4 c6 d4 d5 e5 Bf5"],
  ["B13", "Caro-Kann Defense: Exchange Variation", "e4 c6 d4 d5 exd5 cxd5"],
  ["B14", "Caro-Kann Defense: Panov Attack", "e4 c6 d4 d5 exd5 cxd5 c4"],
  ["B15", "Caro-Kann Defense: Main Line", "e4 c6 d4 d5 Nc3 dxe4 Nxe4"],
  ["B17", "Caro-Kann Defense: Karpov Variation", "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7"],
  ["B18", "Caro-Kann Defense: Classical Variation", "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5"],
  // ---- Sicilian ----
  ["B20", "Sicilian Defense", "e4 c5"],
  ["B20", "Sicilian Defense: Bowdler Attack", "e4 c5 Bc4"],
  ["B21", "Sicilian Defense: Smith-Morra Gambit", "e4 c5 d4 cxd4 c3"],
  ["B21", "Sicilian Defense: Grand Prix Attack", "e4 c5 f4"],
  ["B22", "Sicilian Defense: Alapin Variation", "e4 c5 c3"],
  ["B23", "Sicilian Defense: Closed", "e4 c5 Nc3"],
  ["B27", "Sicilian Defense", "e4 c5 Nf3"],
  ["B27", "Sicilian Defense: Hyperaccelerated Dragon", "e4 c5 Nf3 g6"],
  ["B30", "Sicilian Defense: Old Sicilian", "e4 c5 Nf3 Nc6"],
  ["B30", "Sicilian Defense: Rossolimo Variation", "e4 c5 Nf3 Nc6 Bb5"],
  ["B32", "Sicilian Defense: Open", "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4"],
  ["B33", "Sicilian Defense: Sveshnikov Variation", "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5"],
  ["B34", "Sicilian Defense: Accelerated Dragon", "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6"],
  ["B40", "Sicilian Defense: French Variation", "e4 c5 Nf3 e6"],
  ["B41", "Sicilian Defense: Kan Variation", "e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6"],
  ["B44", "Sicilian Defense: Taimanov Variation", "e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6"],
  ["B50", "Sicilian Defense: Modern Variations", "e4 c5 Nf3 d6"],
  ["B51", "Sicilian Defense: Moscow Variation", "e4 c5 Nf3 d6 Bb5+"],
  ["B54", "Sicilian Defense: Open", "e4 c5 Nf3 d6 d4 cxd4 Nxd4"],
  ["B56", "Sicilian Defense: Open", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3"],
  ["B56", "Sicilian Defense: Classical Variation", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6"],
  ["B60", "Sicilian Defense: Richter-Rauzer Variation", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6 Bg5"],
  ["B70", "Sicilian Defense: Dragon Variation", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6"],
  ["B75", "Sicilian Defense: Dragon, Yugoslav Attack", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3"],
  ["B80", "Sicilian Defense: Scheveningen Variation", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6"],
  ["B90", "Sicilian Defense: Najdorf Variation", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6"],
  ["B90", "Sicilian Defense: Najdorf, English Attack", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3"],
  ["B92", "Sicilian Defense: Najdorf, Opocensky Variation", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2"],
  ["B94", "Sicilian Defense: Najdorf, Main Line", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5"],
  // ---- French ----
  ["C00", "French Defense", "e4 e6"],
  ["C00", "French Defense: Normal Variation", "e4 e6 d4 d5"],
  ["C01", "French Defense: Exchange Variation", "e4 e6 d4 d5 exd5 exd5"],
  ["C02", "French Defense: Advance Variation", "e4 e6 d4 d5 e5"],
  ["C02", "French Defense: Advance Variation, Main Line", "e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3"],
  ["C03", "French Defense: Tarrasch Variation", "e4 e6 d4 d5 Nd2"],
  ["C10", "French Defense: Paulsen Variation", "e4 e6 d4 d5 Nc3"],
  ["C10", "French Defense: Rubinstein Variation", "e4 e6 d4 d5 Nc3 dxe4"],
  ["C11", "French Defense: Classical Variation", "e4 e6 d4 d5 Nc3 Nf6"],
  ["C15", "French Defense: Winawer Variation", "e4 e6 d4 d5 Nc3 Bb4"],
  // ---- 1.e4 e5 ----
  ["C20", "King's Pawn Game", "e4 e5"],
  ["C20", "King's Pawn Game: Wayward Queen Attack", "e4 e5 Qh5"],
  ["C21", "Center Game", "e4 e5 d4 exd4"],
  ["C21", "Danish Gambit", "e4 e5 d4 exd4 c3"],
  ["C23", "Bishop's Opening", "e4 e5 Bc4"],
  ["C24", "Bishop's Opening: Berlin Defense", "e4 e5 Bc4 Nf6"],
  ["C25", "Vienna Game", "e4 e5 Nc3"],
  ["C26", "Vienna Game: Falkbeer Variation", "e4 e5 Nc3 Nf6"],
  ["C29", "Vienna Game: Vienna Gambit", "e4 e5 Nc3 Nf6 f4"],
  ["C30", "King's Gambit", "e4 e5 f4"],
  ["C31", "King's Gambit Declined: Falkbeer Countergambit", "e4 e5 f4 d5"],
  ["C33", "King's Gambit Accepted", "e4 e5 f4 exf4"],
  ["C40", "King's Knight Opening", "e4 e5 Nf3"],
  ["C40", "Latvian Gambit", "e4 e5 Nf3 f5"],
  ["C41", "Philidor Defense", "e4 e5 Nf3 d6"],
  ["C42", "Petrov's Defense", "e4 e5 Nf3 Nf6"],
  ["C42", "Petrov's Defense: Classical Attack", "e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4"],
  ["C43", "Petrov's Defense: Steinitz Attack", "e4 e5 Nf3 Nf6 d4"],
  ["C44", "King's Knight Opening: Normal Variation", "e4 e5 Nf3 Nc6"],
  ["C44", "Ponziani Opening", "e4 e5 Nf3 Nc6 c3"],
  ["C44", "Scotch Gambit", "e4 e5 Nf3 Nc6 d4 exd4 Bc4"],
  ["C45", "Scotch Game", "e4 e5 Nf3 Nc6 d4 exd4 Nxd4"],
  ["C45", "Scotch Game: Classical Variation", "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5"],
  ["C45", "Scotch Game: Schmidt Variation", "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6"],
  ["C46", "Three Knights Opening", "e4 e5 Nf3 Nc6 Nc3"],
  ["C47", "Four Knights Game", "e4 e5 Nf3 Nc6 Nc3 Nf6"],
  ["C47", "Four Knights Game: Scotch Variation", "e4 e5 Nf3 Nc6 Nc3 Nf6 d4"],
  ["C48", "Four Knights Game: Spanish Variation", "e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5"],
  ["C50", "Italian Game", "e4 e5 Nf3 Nc6 Bc4"],
  ["C50", "Italian Game: Hungarian Defense", "e4 e5 Nf3 Nc6 Bc4 Be7"],
  ["C50", "Italian Game: Giuoco Piano", "e4 e5 Nf3 Nc6 Bc4 Bc5"],
  ["C50", "Italian Game: Giuoco Pianissimo", "e4 e5 Nf3 Nc6 Bc4 Bc5 d3"],
  ["C51", "Italian Game: Evans Gambit", "e4 e5 Nf3 Nc6 Bc4 Bc5 b4"],
  ["C53", "Italian Game: Classical Variation", "e4 e5 Nf3 Nc6 Bc4 Bc5 c3"],
  ["C54", "Italian Game: Classical Variation, Main Line", "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4"],
  ["C55", "Italian Game: Two Knights Defense", "e4 e5 Nf3 Nc6 Bc4 Nf6"],
  ["C55", "Italian Game: Two Knights Defense, Modern Bishop's Opening", "e4 e5 Nf3 Nc6 Bc4 Nf6 d3"],
  ["C57", "Italian Game: Two Knights Defense, Knight Attack", "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5"],
  ["C57", "Italian Game: Two Knights Defense, Traxler Counterattack", "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 Bc5"],
  ["C57", "Italian Game: Two Knights Defense, Fried Liver Attack", "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7"],
  ["C58", "Italian Game: Two Knights Defense, Polerio Defense", "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5"],
  ["C60", "Ruy Lopez", "e4 e5 Nf3 Nc6 Bb5"],
  ["C61", "Ruy Lopez: Bird Variation", "e4 e5 Nf3 Nc6 Bb5 Nd4"],
  ["C62", "Ruy Lopez: Steinitz Defense", "e4 e5 Nf3 Nc6 Bb5 d6"],
  ["C63", "Ruy Lopez: Schliemann Defense", "e4 e5 Nf3 Nc6 Bb5 f5"],
  ["C64", "Ruy Lopez: Classical Variation", "e4 e5 Nf3 Nc6 Bb5 Bc5"],
  ["C65", "Ruy Lopez: Berlin Defense", "e4 e5 Nf3 Nc6 Bb5 Nf6"],
  ["C67", "Ruy Lopez: Berlin Defense, Rio de Janeiro Variation", "e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4"],
  ["C68", "Ruy Lopez: Exchange Variation", "e4 e5 Nf3 Nc6 Bb5 a6 Bxc6"],
  ["C70", "Ruy Lopez: Morphy Defense", "e4 e5 Nf3 Nc6 Bb5 a6 Ba4"],
  ["C78", "Ruy Lopez: Morphy Defense, Normal Variation", "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O"],
  ["C80", "Ruy Lopez: Open", "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4"],
  ["C84", "Ruy Lopez: Closed", "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7"],
  ["C88", "Ruy Lopez: Closed, Main Line", "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O"],
  ["C89", "Ruy Lopez: Marshall Attack", "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O c3 d5"],
  // ---- 1.d4 d5 ----
  ["D00", "Queen's Pawn Game", "d4 d5"],
  ["D00", "Blackmar-Diemer Gambit", "d4 d5 e4"],
  ["D00", "Queen's Pawn Game: Accelerated London System", "d4 d5 Bf4"],
  ["D02", "Queen's Pawn Game: Zukertort Variation", "d4 d5 Nf3"],
  ["D02", "Queen's Pawn Game: London System", "d4 d5 Nf3 Nf6 Bf4"],
  ["D04", "Queen's Pawn Game: Colle System", "d4 d5 Nf3 Nf6 e3"],
  ["D06", "Queen's Gambit", "d4 d5 c4"],
  ["D07", "Queen's Gambit Declined: Chigorin Defense", "d4 d5 c4 Nc6"],
  ["D08", "Queen's Gambit Declined: Albin Countergambit", "d4 d5 c4 e5"],
  ["D10", "Slav Defense", "d4 d5 c4 c6"],
  ["D11", "Slav Defense: Modern Line", "d4 d5 c4 c6 Nf3"],
  ["D15", "Slav Defense: Three Knights Variation", "d4 d5 c4 c6 Nf3 Nf6 Nc3"],
  ["D17", "Slav Defense: Czech Variation", "d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5"],
  ["D43", "Semi-Slav Defense", "d4 d5 c4 c6 Nf3 Nf6 Nc3 e6"],
  ["D45", "Semi-Slav Defense: Normal Variation", "d4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3 Nbd7"],
  ["D47", "Semi-Slav Defense: Meran Variation", "d4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3 Nbd7 Bd3 dxc4 Bxc4 b5"],
  ["D20", "Queen's Gambit Accepted", "d4 d5 c4 dxc4"],
  ["D30", "Queen's Gambit Declined", "d4 d5 c4 e6"],
  ["D31", "Queen's Gambit Declined: Queen's Knight Variation", "d4 d5 c4 e6 Nc3"],
  ["D35", "Queen's Gambit Declined: Exchange Variation", "d4 d5 c4 e6 Nc3 Nf6 cxd5"],
  ["D37", "Queen's Gambit Declined: Three Knights Variation", "d4 d5 c4 e6 Nc3 Nf6 Nf3"],
  ["D38", "Queen's Gambit Declined: Ragozin Defense", "d4 d5 c4 e6 Nc3 Nf6 Nf3 Bb4"],
  ["D50", "Queen's Gambit Declined: Modern Variation", "d4 d5 c4 e6 Nc3 Nf6 Bg5"],
  ["D80", "Grünfeld Defense", "d4 Nf6 c4 g6 Nc3 d5"],
  ["D85", "Grünfeld Defense: Exchange Variation", "d4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7"],
  // ---- 1.d4 Nf6 2.c4 e6 / g6 ----
  ["E00", "Indian Defense: East Indian Defense", "d4 Nf6 c4 e6"],
  ["E00", "Catalan Opening", "d4 Nf6 c4 e6 g3"],
  ["E11", "Bogo-Indian Defense", "d4 Nf6 c4 e6 Nf3 Bb4+"],
  ["E12", "Queen's Indian Defense", "d4 Nf6 c4 e6 Nf3 b6"],
  ["E20", "Nimzo-Indian Defense", "d4 Nf6 c4 e6 Nc3 Bb4"],
  ["E32", "Nimzo-Indian Defense: Classical Variation", "d4 Nf6 c4 e6 Nc3 Bb4 Qc2"],
  ["E40", "Nimzo-Indian Defense: Rubinstein Variation", "d4 Nf6 c4 e6 Nc3 Bb4 e3"],
  ["E60", "King's Indian Defense", "d4 Nf6 c4 g6"],
  ["E70", "King's Indian Defense: Normal Variation", "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6"],
  ["E76", "King's Indian Defense: Four Pawns Attack", "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f4"],
  ["E80", "King's Indian Defense: Sämisch Variation", "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3"],
  ["E92", "King's Indian Defense: Classical Variation", "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5"],
];

/** Longest book line, in plies. */
export const MAX_BOOK_PLIES = 16;

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

/** Book key: board, side to move and castling rights. */
export function bookKey(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 3).join(" ");
}

let book: Map<string, Opening> | null = null;

/**
 * Builds the position map. A position reached exactly at the end of a line takes that line's
 * name; an intermediate position without its own line inherits the deepest named ancestor
 * from the first line that passes through it.
 */
export function buildBook(lines: typeof BOOK_LINES = BOOK_LINES): Map<string, Opening> {
  const exact = new Map<string, Opening>();
  const paths: string[][] = [];
  for (const [eco, name, moves] of lines) {
    const sans = moves.split(" ");
    if (sans.length > MAX_BOOK_PLIES) throw new Error(`book line too long: ${name}`);
    const c = new Chess();
    const keys: string[] = [];
    for (const san of sans) {
      try {
        c.move(san);
      } catch {
        throw new Error(`illegal book move ${san} in ${eco} ${name}`);
      }
      keys.push(bookKey(c.fen()));
    }
    exact.set(keys[keys.length - 1]!, { eco, name });
    paths.push(keys);
  }
  const map = new Map(exact);
  for (const keys of paths) {
    let named: Opening | null = null;
    for (const k of keys) {
      named = exact.get(k) ?? named;
      if (!map.has(k) && named) map.set(k, named);
    }
  }
  return map;
}

function getBook(): Map<string, Opening> {
  book ??= buildBook();
  return book;
}

export interface BookResult {
  /** Number of leading plies whose resulting position is in the book. */
  bookPlies: number;
  /** Opening of the last book position, or null when the game left theory at move 1. */
  opening: Opening | null;
}

/**
 * Counts the contiguous leading book plies of a game.
 * `fens[0]` is the start position and `fens[i]` the position after ply i. Games that don't
 * start from the standard position (SetUp/FEN headers) have no book.
 */
export function detectBook(fens: readonly string[]): BookResult {
  if (fens.length === 0 || bookKey(fens[0]!) !== bookKey(START_FEN)) return { bookPlies: 0, opening: null };
  const map = getBook();
  let bookPlies = 0;
  let opening: Opening | null = null;
  for (let i = 1; i < fens.length && i <= MAX_BOOK_PLIES; i++) {
    const hit = map.get(bookKey(fens[i]!));
    if (!hit) break;
    bookPlies = i;
    opening = hit;
  }
  return { bookPlies, opening };
}
