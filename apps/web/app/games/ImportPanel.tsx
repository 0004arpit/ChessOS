"use client";

import { useRouter } from "next/navigation";
import { type DragEvent, type FormEvent, useState } from "react";

type Banner = { kind: "info" | "ok" | "error"; text: string } | null;

interface ApiErrorBody {
  error?: { code?: string; message?: string; retryAfter?: number };
}

const MAX_SYNC_ATTEMPTS = 20;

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
      ? "border-red-500/40 bg-red-500/10 text-red-200"
      : banner.kind === "ok"
        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
        : "border-sky-500/40 bg-sky-500/10 text-sky-200";
  return (
    <p role="status" data-testid="import-banner" className={`rounded border px-3 py-2 text-sm ${style}`}>
      {banner.text}
    </p>
  );
}

function ChessComSync({ accounts }: { accounts: { username: string; lastSyncedAt: string | null }[] }) {
  const router = useRouter();
  const [username, setUsername] = useState(accounts[0]?.username ?? "");
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);

  async function sync(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setBanner({ kind: "info", text: "Syncing recent months from Chess.com…" });
    let imported = 0;
    let skipped = 0;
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
        const { res, json } = await postJson("/api/import/chesscom", { username, months });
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
        monthsSynced += Number(json.monthsSynced ?? 0);
        monthsUnchanged += Number(json.monthsUnchanged ?? 0);
        quotaRemaining = Number(json.quotaRemaining ?? 0);
        const pending = Array.isArray(json.pendingMonths) ? (json.pendingMonths as string[]) : [];
        busyMessage = null;
        if (pending.length === 0 || quotaRemaining === 0) {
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
          `Imported ${imported} new game${imported === 1 ? "" : "s"} (${skipped} skipped). ` +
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
    <section className="space-y-3 rounded-lg border border-neutral-800 p-5">
      <h2 className="font-semibold">Connect Chess.com</h2>
      <p className="text-xs text-neutral-500">
        Imports your last 3 months of public games. Closed months are never re-downloaded. Up to 2 usernames.
      </p>
      <form onSubmit={sync} className="flex gap-2">
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="Chess.com username"
          required
          pattern="[A-Za-z0-9_\-]{3,25}"
          aria-label="Chess.com username"
          className="flex-1 rounded border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded bg-sky-600 px-4 py-2 text-sm font-medium hover:bg-sky-500 disabled:opacity-50"
        >
          {busy ? "Syncing…" : "Sync"}
        </button>
      </form>
      {accounts.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-xs text-neutral-400">
          {accounts.map((a) => (
            <li key={a.username}>
              <button
                type="button"
                onClick={() => setUsername(a.username)}
                className="rounded border border-neutral-700 px-2 py-0.5 hover:bg-neutral-800"
              >
                {a.username}
                {a.lastSyncedAt && <span className="text-neutral-600"> · synced {a.lastSyncedAt.slice(0, 10)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <BannerView banner={banner} />
    </section>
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
      className={`space-y-3 rounded-lg border p-5 ${dragging ? "border-sky-500 bg-sky-500/5" : "border-neutral-800"}`}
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
          className="w-full rounded border border-neutral-700 bg-neutral-900 px-3 py-2 font-mono text-xs"
        />
        <div className="flex items-center gap-2">
          <label className="cursor-pointer rounded border border-neutral-700 px-3 py-1.5 text-sm hover:bg-neutral-800">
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
            className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-sm"
          >
            <option value="auto">I played: detect</option>
            <option value="white">I played White</option>
            <option value="black">I played Black</option>
          </select>
          <button
            type="submit"
            disabled={busy || !pgn.trim()}
            className="ml-auto rounded bg-sky-600 px-4 py-1.5 text-sm font-medium hover:bg-sky-500 disabled:opacity-50"
          >
            {busy ? "Uploading…" : "Upload"}
          </button>
        </div>
      </form>
      <BannerView banner={banner} />
    </section>
  );
}
