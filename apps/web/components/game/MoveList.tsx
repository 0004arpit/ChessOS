"use client";

import { useEffect, useRef } from "react";
import { type MoveClass, moveClassFromCode } from "@chessos/core";
import type { GamePosition } from "@/lib/analysis/positions";

export const CLASS_MARK: Partial<Record<MoveClass, { mark: string; className: string }>> = {
  inaccuracy: { mark: "?!", className: "text-yellow-300" },
  mistake: { mark: "?", className: "text-orange-400" },
  blunder: { mark: "??", className: "text-red-400" },
  best: { mark: "★", className: "text-emerald-400/70" },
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
    if (p === null) return <span className="px-2 text-neutral-600">…</span>;
    const cls = classes?.[p - 1] !== undefined ? moveClassFromCode(classes[p - 1]!) : null;
    const mark = cls ? CLASS_MARK[cls] : undefined;
    const active = p === ply;
    return (
      <button
        ref={active ? activeRef : undefined}
        type="button"
        onClick={() => onSelect(p)}
        data-ply={p}
        className={`w-full rounded px-2 py-0.5 text-left font-mono text-sm ${active ? "bg-sky-700 text-white" : "hover:bg-neutral-800"}`}
      >
        {positions[p]!.san}
        {mark && <span className={`ml-1 ${mark.className}`}>{mark.mark}</span>}
      </button>
    );
  };

  return (
    <ol className="max-h-[420px] overflow-y-auto rounded border border-neutral-800 p-2" data-testid="move-list">
      {rows.map(([num, w, b]) => (
        <li key={num} className="grid grid-cols-[2.5rem_1fr_1fr] items-center gap-1">
          <span className="text-right text-xs text-neutral-500">{num}.</span>
          {cell(w)}
          {cell(b)}
        </li>
      ))}
      {rows.length === 0 && <li className="text-sm text-neutral-500">No moves.</li>}
    </ol>
  );
}
