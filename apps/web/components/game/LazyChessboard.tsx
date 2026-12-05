"use client";

import dynamic from "next/dynamic";
import type { Chessboard as Board } from "react-chessboard";

/**
 * react-chessboard loaded in its own chunk after the page is interactive, so the page's first
 * JavaScript does not include it. Callers give the board a fixed-size box; the placeholder fills
 * that box, so nothing shifts when the board arrives.
 */
export const Chessboard = dynamic(() => import("react-chessboard").then((m) => m.Chessboard), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse rounded-control bg-surface-hover" data-testid="board-loading" />,
}) as typeof Board; // same props as the real board, so callers keep their callback types
