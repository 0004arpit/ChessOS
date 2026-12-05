"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type DragEvent, type FormEvent, useState } from "react";

type Banner = { kind: "info" | "ok" | "error"; text: string } | null;

interface ApiErrorBody {
  error?: { code?: string; message?: string; retryAfter?: number };
}

const MAX_SYNC_ATTEMPTS = 20;

const TYPE_OPTIONS = [
  { value: "all", label: "All types" },
  { value: "rapid", label: "Rapid" },
  { value: "blitz", label: "Blitz" },
  { value: "bullet", label: "Bullet" },
  { value: "daily", label: "Daily" },
] as const;
type TypeOption = (typeof TYPE_OPTIONS)[number]["value"];

const COUNT_OPTIONS = ["25", "50", "100", "250", "all", "custom"] as const;
type CountOption = (typeof COUNT_OPTIONS)[number];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown> & ApiErrorBody;
  return { res, json };
}

export function ImportPanel({ accounts }: { accounts: { username: string; lastSyncedAt: string | null }[] }) {
  return (
    <div className="grid grid-cols-2 gap-6">
      <ChessComSync accounts={accounts} />
      <PgnUpload />
    </div>
  );
}

function BannerView({ banner }: { banner: Banner }) {
  if (!banner) return null;
  const style =
    banner.kind === "error"
      ? "border-border bg-surface text-status-danger"
      : banner.kind === "ok"
        ? "border-border bg-surface text-status-success"
        : "border-accent bg-accent-subtle text-fg";
  return (
    <p role="status" data-testid="import-banner" className={`rounded-control border px-3 py-2 text-body-sm ${style}`}>
      {banner.text}
    </p>
  );
}

function ChessComSync({ accounts }: { accounts: { username: string; lastSyncedAt: string | null }[] }) {
  const router = useRouter();
  const [username, setUsername] = useState(accounts[0]?.username ?? "");
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);
  const [type, setType] = useState<TypeOption>("all");
  const [countOpt, setCountOpt] = useState<CountOption>("all");
  const [customCount, setCustomCount] = useState("10");

  async function sync(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const maxGames =
      countOpt === "all" ? undefined : countOpt === "custom" ? Math.floor(Number(customCount)) : Number(countOpt);
    if (maxGames !== undefined && !(maxGames >= 1 && maxGames <= 1500)) {
      setBanner({ kind: "error", text: "Enter a number of games between 1 and 1500." });
      return;
    }
    const timeClasses = type === "all" ? undefined : [type];
    setBusy(true);
    setBanner({ kind: "info", text: "Syncing recent months from Chess.com…" });
    let imported = 0;
    let skipped = 0;
    let filtered = 0;
    let beyondLimit = 0;
    let monthsSynced = 0;
    let monthsUnchanged = 0;
    let quotaRemaining: number | null = null;
    let months: string[] | undefined;
    let finished = false;
    let busyMessage: string | null = null;
    try {
      // Serial loop: the server handles one batch of months per call; "busy" means both
      // import slots are taken (or Chess.com asked us to slow down), so back off with jitter.
      for (let attempt = 0; attempt < MAX_SYNC_ATTEMPTS; attempt++) {
        // maxGames is the total for this sync: each call only asks for what is still missing.
        const { res, json } = await postJson("/api/import/chesscom", {
          username,
          months,
          timeClasses,
          maxGames: maxGames === undefined ? undefined : maxGames - imported,
        });
        if (res.status === 503 && json.error?.code === "busy") {
          const wait = (json.error.retryAfter ?? 5) * 1000 + Math.random() * 1000;
          busyMessage = json.error.message ?? "Waiting for a free import slot…";
          setBanner({ kind: "info", text: busyMessage });
          await sleep(wait);
          continue;
        }
        if (!res.ok) {
          setBanner({ kind: "error", text: json.error?.message ?? `Import failed (${res.status}).` });
          return;
        }
        imported += Number(json.imported ?? 0);
        skipped += Number(json.skipped ?? 0);
        filtered += Number(json.filtered ?? 0);
        beyondLimit += Number(json.beyondLimit ?? 0);
        monthsSynced += Number(json.monthsSynced ?? 0);
        monthsUnchanged += Number(json.monthsUnchanged ?? 0);
        quotaRemaining = Number(json.quotaRemaining ?? 0);
        const pending = Array.isArray(json.pendingMonths) ? (json.pendingMonths as string[]) : [];
        busyMessage = null;
        if (pending.length === 0 || quotaRemaining === 0 || json.limitReached === true) {
          finished = true;
          break;
        }
        months = pending;
        setBanner({ kind: "info", text: `Imported ${imported} so far… continuing with ${pending.join(", ")}` });
      }
      if (!finished) {
        // Retries ran out while the server was still busy (or months were still pending).
        setBanner({
          kind: "error",
          text:
            (busyMessage ? "Import servers are busy. " : "Sync stopped before finishing. ") +
            (imported > 0 ? `Imported ${imported} game(s) so far. ` : "") +
            "Please try again in a few minutes.",
        });
        if (imported > 0) router.refresh();
        return;
      }
      setBanner({
        kind: "ok",
        text:
          `Imported ${imported} new game${imported === 1 ? "" : "s"} (${skipped} skipped` +
          (filtered > 0 ? `, ${filtered} of other types` : "") +
          (beyondLimit > 0 ? `, ${beyondLimit} older ones left for later` : "") +
          "). " +
          `${monthsSynced} month(s) fetched, ${monthsUnchanged} unchanged.` +
          (quotaRemaining !== null ? ` ${quotaRemaining} games left in your quota.` : ""),
      });
      router.refresh();
    } catch {
      setBanner({ kind: "error", text: "Network error. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-container border border-border p-5">
      <h2 className="font-semibold">Connect Chess.com</h2>
      <p className="text-caption text-fg-tertiary">
        Imports your last 3 months of public games, newest first. Closed months are never re-downloaded. Up to 2
        usernames.
      </p>
      <form onSubmit={sync} className="flex flex-wrap gap-2">
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="Chess.com username"
          required
          pattern="[A-Za-z0-9_\-]{3,25}"
          aria-label="Chess.com username"
          className="flex-1 rounded-control border border-border-control bg-surface px-3 py-2 text-body-sm"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded-control bg-fg text-canvas px-4 py-2 text-body-sm font-medium hover:opacity-90 disabled:opacity-50"
        >
          {busy ? "Syncing…" : "Sync"}
        </button>
        <div className="flex basis-full items-center gap-2 text-body-sm">
          <select
            value={type}
            onChange={(e) => setType(e.target.value as TypeOption)}
            aria-label="Game type"
            className="rounded-control border border-border-control bg-surface px-2 py-1.5"
          >
            {TYPE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            value={countOpt}
            onChange={(e) => setCountOpt(e.target.value as CountOption)}
            aria-label="How many games"
            className="rounded-control border border-border-control bg-surface px-2 py-1.5"
          >
            {COUNT_OPTIONS.map((c) => (
              <option key={c} value={c}>
                {c === "all" ? "All (last 3 months)" : c === "custom" ? "Custom…" : `Newest ${c}`}
              </option>
            ))}
          </select>
          {countOpt === "custom" && (
            <input
              type="number"
              min={1}
              max={1500}
              value={customCount}
              onChange={(e) => setCustomCount(e.target.value)}
              aria-label="Custom number of games"
              className="w-20 rounded-control border border-border-control bg-surface px-2 py-1.5"
            />
          )}
        </div>
      </form>
      {accounts.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-caption text-fg-secondary">
          {accounts.map((a) => (
            <li key={a.username}>
              <button
                type="button"
                onClick={() => setUsername(a.username)}
                className="rounded-control border border-border-strong px-2 py-0.5 hover:bg-surface-hover"
              >
                {a.username}
                {a.lastSyncedAt && <span className="text-fg-tertiary"> · synced {a.lastSyncedAt.slice(0, 10)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <BannerView banner={banner} />
      <LinkImport defaultUsername={accounts[0]?.username ?? ""} />
    </section>
  );
}

/** Imports one game by its Chess.com URL (looked up in the player's monthly archives). */
function LinkImport({ defaultUsername }: { defaultUsername: string }) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [username, setUsername] = useState(defaultUsername);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);
  const [gameId, setGameId] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !url.trim()) return;
    setBusy(true);
    setGameId(null);
    setBanner({ kind: "info", text: "Looking for the game in the player's Chess.com archives…" });
    try {
      const { res, json } = await postJson("/api/import/chesscom-link", {
        url: url.trim(),
        username: username.trim() ? username.trim() : undefined,
      });
      if (!res.ok) {
        setBanner({ kind: "error", text: json.error?.message ?? `Import failed (${res.status}).` });
        return;
      }
      const id = typeof json.gameId === "string" ? json.gameId : null;
      setGameId(id);
      setBanner({ kind: "ok", text: json.duplicate ? "You already have this game." : "Game imported." });
      setUrl("");
      router.refresh();
    } catch {
      setBanner({ kind: "error", text: "Network error. Try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 border-t border-border pt-3" data-testid="link-import">
      <form onSubmit={submit} className="flex gap-2">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://www.chess.com/game/live/…"
          aria-label="Chess.com game link"
          className="min-w-0 flex-1 rounded-control border border-border-control bg-surface px-3 py-1.5 text-body-sm"
        />
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="player"
          aria-label="Player username for the link"
          pattern="[A-Za-z0-9_\-]{3,25}"
          className="w-28 rounded-control border border-border-control bg-surface px-2 py-1.5 text-body-sm"
        />
        <button
          type="submit"
          disabled={busy || !url.trim()}
          className="rounded-control border border-border-control px-3 py-1.5 text-body-sm hover:bg-surface-hover disabled:opacity-50"
        >
          {busy ? "Importing…" : "Import link"}
        </button>
      </form>
      {banner && (
        <div className="flex items-center gap-3">
          <BannerView banner={banner} />
          {gameId && (
            <Link href={`/games/${gameId}`} className="text-body-sm text-fg underline decoration-border-control underline-offset-4 hover:decoration-fg" data-testid="link-import-open">
              Open &amp; analyze →
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

const MAX_PGN_BYTES = 1_000_000;

function PgnUpload() {
  const router = useRouter();
  const [pgn, setPgn] = useState("");
  const [color, setColor] = useState<"auto" | "white" | "black">("auto");
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);

  async function readFile(file: File) {
    if (file.size > MAX_PGN_BYTES) {
      setBanner({ kind: "error", text: "That file is over 1 MB. Split it into smaller files." });
      return;
    }
    setPgn(await file.text());
    setBanner({ kind: "info", text: `Loaded ${file.name}.` });
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) void readFile(file);
  }

  async function upload(e: FormEvent) {
    e.preventDefault();
    if (busy || !pgn.trim()) return;
    if (new TextEncoder().encode(pgn).length > MAX_PGN_BYTES) {
      setBanner({ kind: "error", text: "PGN is over 1 MB." });
      return;
    }
    setBusy(true);
    setBanner({ kind: "info", text: "Checking games…" });
    try {
      const { res, json } = await postJson("/api/import/pgn", { pgn, color });
      if (!res.ok) {
        setBanner({ kind: "error", text: json.error?.message ?? `Upload failed (${res.status}).` });
        return;
      }
      const errors = Array.isArray(json.errors) ? (json.errors as { index: number; reason: string }[]) : [];
      setBanner({
        kind: errors.length && !json.imported ? "error" : "ok",
        text:
          `Imported ${Number(json.imported)} game(s); ${Number(json.duplicates)} duplicate(s)` +
          (errors.length ? `; ${errors.length} rejected (${[...new Set(errors.map((x) => x.reason))].join(", ")})` : "") +
          `. ${Number(json.quotaRemaining)} games left in your quota.`,
      });
      if (Number(json.imported) > 0) {
        setPgn("");
        router.refresh();
      }
    } catch {
      setBanner({ kind: "error", text: "Network error. Try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className={`space-y-3 rounded-container border p-5 ${dragging ? "border-accent bg-accent-subtle" : "border-border"}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <h2 className="font-semibold">Upload PGN</h2>
      <form onSubmit={upload} className="space-y-2">
        <textarea
          value={pgn}
          onChange={(e) => setPgn(e.target.value)}
          rows={4}
          placeholder="Paste PGN here, or drop a .pgn file on this box (up to 200 games, 1 MB)"
          aria-label="PGN text"
          className="w-full rounded-control border border-border-control bg-surface px-3 py-2 font-mono text-caption"
        />
        <div className="flex items-center gap-2">
          <label className="cursor-pointer rounded-control border border-border-strong px-3 py-1.5 text-body-sm hover:bg-surface-hover">
            Choose file
            <input
              type="file"
              accept=".pgn,text/plain"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void readFile(f);
              }}
            />
          </label>
          <select
            value={color}
            onChange={(e) => setColor(e.target.value as typeof color)}
            aria-label="Your color"
            className="rounded-control border border-border-control bg-surface px-2 py-1.5 text-body-sm"
          >
            <option value="auto">I played: detect</option>
            <option value="white">I played White</option>
            <option value="black">I played Black</option>
          </select>
          <button
            type="submit"
            disabled={busy || !pgn.trim()}
            className="ml-auto inline-flex h-8 items-center rounded-control border border-border-control px-3 text-label text-fg hover:bg-surface-hover disabled:text-fg-disabled disabled:hover:bg-transparent"
          >
            {busy ? "Uploading…" : "Upload"}
          </button>
        </div>
      </form>
      <BannerView banner={banner} />
    </section>
  );
}
