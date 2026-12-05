"use client";

import { useEffect, useRef } from "react";
import { type MoveClass, moveClassFromCode } from "@chessus/core";
import type { GamePosition } from "@/lib/analysis/positions";

export const CLASS_MARK: Partial<Record<MoveClass, { mark: string; className: string }>> = {
  inaccuracy: { mark: "?!", className: "text-move-inaccuracy" },
  mistake: { mark: "?", className: "text-move-mistake" },
  blunder: { mark: "??", className: "text-move-blunder" },
  best: { mark: "★", className: "text-move-best" },
};

/** Two-column SAN list; each move is a button that jumps to the position after it. */
export function MoveList({
  positions,
  classes,
  ply,
  onSelect,
}: {
  positions: GamePosition[];
  classes: number[] | null;
  ply: number;
  onSelect: (ply: number) => void;
}) {
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [ply]);

  const startFen = positions[0]!.fen.split(" ");
  const blackFirst = startFen[1] === "b";
  const startMove = Number(startFen[5]) || 1;

  // rows of [moveNumber, whitePly | null, blackPly | null]
  const rows: [number, number | null, number | null][] = [];
  for (let p = 1; p < positions.length; p++) {
    const isWhite = blackFirst ? p % 2 === 0 : p % 2 === 1;
    const num = startMove + Math.floor((p - 1 + (blackFirst ? 1 : 0)) / 2);
    if (isWhite || rows.length === 0) rows.push([num, isWhite ? p : null, isWhite ? null : p]);
    else rows[rows.length - 1]![2] = p;
  }

  const cell = (p: number | null) => {
    if (p === null) return <span className="px-2 text-fg-tertiary">…</span>;
    const cls = classes?.[p - 1] !== undefined ? moveClassFromCode(classes[p - 1]!) : null;
    const mark = cls ? CLASS_MARK[cls] : undefined;
    const active = p === ply;
    return (
      <button
        ref={active ? activeRef : undefined}
        type="button"
        onClick={() => onSelect(p)}
        data-ply={p}
        aria-current={active ? "true" : undefined}
        className={`w-full rounded-control px-2 py-0.5 text-left font-mono text-body-sm tabular-nums ${active ? "bg-accent-subtle text-fg" : "text-fg hover:bg-surface-hover"}`}
      >
        {positions[p]!.san}
        {mark && <span className={`ml-0.5 ${mark.className}`}>{mark.mark}</span>}
      </button>
    );
  };

  return (
    <ol className="max-h-105 overflow-y-auto rounded-container border border-border p-2" aria-label="Moves" data-testid="move-list">
      {rows.map(([num, w, b]) => (
        <li key={num} className="grid grid-cols-[2.5rem_1fr_1fr] items-center gap-1">
          <span className="text-right font-mono text-caption tabular-nums text-fg-tertiary">{num}.</span>
          {cell(w)}
          {cell(b)}
        </li>
      ))}
      {rows.length === 0 && <li className="text-body-sm text-fg-tertiary">No moves.</li>}
    </ol>
  );
}
