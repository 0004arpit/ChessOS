/**
 * Minimal UCI client for Stockfish running in a browser Web Worker.
 *
 * The worker script is the stockfish.js file itself (copied to /public/stockfish
 * by scripts/copy-stockfish.mjs). We use the lite single-threaded build, which
 * needs no SharedArrayBuffer and so no COOP/COEP headers.
 *
 * One search at a time: callers must await each `analyse` before starting the next.
 */

export const STOCKFISH_LITE_SINGLE_URL = "/stockfish/stockfish-19-lite-single.js";
export const ENGINE_ID = "sf19-lite-single";

/** Score from the side-to-move's point of view, as UCI reports it. */
export type UciScore = { kind: "cp"; value: number } | { kind: "mate"; value: number };

export interface SearchResult {
  /** Score from the side-to-move's point of view. */
  score: UciScore;
  depth: number;
  bestMove: string | null;
  pv: string[];
  nodes: number | null;
}

type LineListener = (line: string) => void;

export class StockfishEngine {
  private readonly worker: Worker;
  private readonly listeners = new Set<LineListener>();
  private fatal: Error | null = null;
  private busy = false;

  private constructor(url: string) {
    this.worker = new Worker(url);
    this.worker.onmessage = (ev: MessageEvent<unknown>) => {
      const data = typeof ev.data === "string" ? ev.data : String(ev.data);
      for (const line of data.split("\n")) {
        if (line.length > 0) for (const l of [...this.listeners]) l(line);
      }
    };
    this.worker.onerror = (ev: ErrorEvent) => {
      this.fatal = new Error(`Stockfish worker error: ${ev.message || "failed to load"}`);
      for (const l of [...this.listeners]) l("__worker_error__");
    };
  }

  /** Spawns the worker and completes the UCI handshake. */
  static async create(url: string = STOCKFISH_LITE_SINGLE_URL, timeoutMs = 20_000) {
    const engine = new StockfishEngine(url);
    try {
      await engine.command("uci", (l) => l === "uciok", timeoutMs);
      await engine.isReady(timeoutMs);
    } catch (err) {
      engine.terminate();
      throw err;
    }
    return engine;
  }

  /** Clears the hash table so separate runs are comparable. */
  async newGame(): Promise<void> {
    this.worker.postMessage("ucinewgame");
    await this.isReady();
  }

  async setOption(name: string, value: string | number): Promise<void> {
    this.worker.postMessage(`setoption name ${name} value ${value}`);
    await this.isReady();
  }

  /** Fixed-depth search of one position. */
  async analyse(fen: string, depth: number): Promise<SearchResult> {
    if (this.busy) throw new Error("StockfishEngine: a search is already running");
    this.busy = true;
    try {
      let last: SearchResult | null = null;
      const off = this.onLine((line) => {
        const info = parseInfoLine(line);
        if (info) last = info;
      });
      this.worker.postMessage(`position fen ${fen}`);
      let bestLine: string;
      try {
        bestLine = await this.command(`go depth ${depth}`, (l) => l.startsWith("bestmove"), 120_000);
      } finally {
        off();
      }
      const final = last as SearchResult | null;
      if (!final) throw new Error(`No score reported for ${fen}`);
      const bm = bestLine.split(/\s+/)[1];
      return { ...final, bestMove: bm && bm !== "(none)" ? bm : null };
    } finally {
      this.busy = false;
    }
  }

  terminate(): void {
    this.worker.terminate();
    this.listeners.clear();
  }

  private isReady(timeoutMs = 20_000): Promise<string> {
    return this.command("isready", (l) => l === "readyok", timeoutMs);
  }

  private onLine(l: LineListener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /** Sends `cmd` and resolves with the first line matching `done`. */
  private command(cmd: string, done: (line: string) => boolean, timeoutMs: number): Promise<string> {
    if (this.fatal) return Promise.reject(this.fatal);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(`Stockfish timed out after ${timeoutMs} ms waiting on "${cmd}"`));
      }, timeoutMs);
      const off = this.onLine((line) => {
        if (line === "__worker_error__") {
          clearTimeout(timer);
          off();
          reject(this.fatal ?? new Error("Stockfish worker error"));
        } else if (done(line)) {
          clearTimeout(timer);
          off();
          resolve(line);
        }
      });
      this.worker.postMessage(cmd);
    });
  }
}

/** Parses a UCI `info ... score ...` line; ignores bound-only (aspiration) lines. */
export function parseInfoLine(line: string): SearchResult | null {
  if (!line.startsWith("info ") || !line.includes(" score ")) return null;
  const t = line.split(/\s+/);
  const at = (key: string) => t.indexOf(key);
  if (at("lowerbound") !== -1 || at("upperbound") !== -1) return null;
  const mpv = at("multipv");
  if (mpv !== -1 && t[mpv + 1] !== "1") return null;
  const s = at("score");
  const kind = t[s + 1];
  const value = Number(t[s + 2]);
  if ((kind !== "cp" && kind !== "mate") || !Number.isFinite(value)) return null;
  const d = at("depth");
  const n = at("nodes");
  const pv = at("pv");
  return {
    score: { kind, value },
    depth: d !== -1 ? Number(t[d + 1]) : 0,
    bestMove: null,
    pv: pv !== -1 ? t.slice(pv + 1) : [],
    nodes: n !== -1 ? Number(t[n + 1]) : null,
  };
}

/** Flips a side-to-move score to White's point of view. */
export function toWhitePov(score: UciScore, sideToMove: "w" | "b"): UciScore {
  return sideToMove === "w" ? score : { kind: score.kind, value: -score.value };
}

export function formatScore(score: UciScore): string {
  if (score.kind === "mate") return score.value === 0 ? "#" : `#${score.value}`;
  const pawns = score.value / 100;
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(2)}`;
}
