"use client";

import { type MouseEvent, useMemo, useRef } from "react";
import { type MoveClass, formatEval, moveClassFromCode, winPercentFromEval } from "@chessus/core";

const W = 800;
const H = 140;

/** Only events worth attention get a mark (DESIGN.md §9). The glyph goes in the label and title. */
const MARK: Partial<Record<MoveClass, { glyph: string; fill: string; text: string }>> = {
  inaccuracy: { glyph: "?!", fill: "fill-move-inaccuracy", text: "text-move-inaccuracy" },
  mistake: { glyph: "?", fill: "fill-move-mistake", text: "text-move-mistake" },
  blunder: { glyph: "??", fill: "fill-move-blunder", text: "text-move-blunder" },
};

const moveLabel = (ply: number) => `${Math.ceil(ply / 2)}${ply % 2 === 1 ? "." : "…"}`;

/**
 * White's win% over plies: the light area is White's share, the dark ground Black's, the dashed
 * line 50%. Click anywhere to jump to the nearest ply. The three biggest marked swings are
 * labeled directly (move, SAN + glyph, eval); there is no legend.
 */
export function EvalGraph({
  evals,
  classes,
  sans,
  ply,
  onSelect,
}: {
  evals: number[];
  classes: number[];
  /** SAN per ply index (index 0 = start position, unused). Optional; labels fall back to the move number. */
  sans?: (string | null | undefined)[];
  ply: number;
  onSelect: (ply: number) => void;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const n = evals.length;
  const xPct = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * 100);

  // The curve, marks and labels depend only on the analysis, not on the current ply, so stepping
  // through moves re-renders just the cursor line.
  const { chart, labels } = useMemo(() => {
    const xs = (i: number) => (evals.length <= 1 ? 0 : (i / (evals.length - 1)) * W);
    const y = (e: number) => (1 - winPercentFromEval(e) / 100) * H;
    const line = evals.map((e, i) => `${i ? "L" : "M"}${xs(i).toFixed(1)},${y(e).toFixed(1)}`).join(" ");
    const area = `${line} L${W},${H} L0,${H} Z`;

    const marked = classes.flatMap((c, i) => {
      const cls = moveClassFromCode(c);
      const mark = MARK[cls];
      if (!mark) return [];
      const p = i + 1;
      const swing = Math.abs(winPercentFromEval(evals[p]!) - winPercentFromEval(evals[p - 1]!));
      return [{ p, cls, mark, e: evals[p]!, swing }];
    });

    const dots = marked.map(({ p, cls, mark, e }) => (
      <circle key={p} cx={xs(p)} cy={y(e)} r={4} className={`${mark.fill} stroke-canvas`} strokeWidth={1}>
        <title>{`${moveLabel(p)} ${sans?.[p] ?? ""}${mark.glyph} ${cls}, ${formatEval(e)}`}</title>
      </circle>
    ));

    const top = [...marked].sort((a, b) => b.swing - a.swing).slice(0, 3);
    return {
      chart: (
        <>
          <path d={area} className="fill-eval-white" />
          <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="stroke-eval-midline" strokeDasharray="4 4" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          {dots}
        </>
      ),
      labels: top.map(({ p, mark, e }) => ({
        p,
        left: (p / Math.max(1, evals.length - 1)) * 100,
        top: (y(e) / H) * 100,
        text: `${moveLabel(p)} ${sans?.[p] ?? ""}`,
        glyph: mark.glyph,
        glyphClass: mark.text,
        evalText: formatEval(e).replace("-", "−"),
      })),
    };
  }, [evals, classes, sans]);

  function click(ev: MouseEvent<SVGSVGElement>) {
    const r = ref.current?.getBoundingClientRect();
    if (!r || n === 0) return;
    const frac = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
    onSelect(Math.round(frac * (n - 1)));
  }

  return (
    <figure className="space-y-1">
      <div className="relative">
        <svg
          ref={ref}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="block h-36 w-full cursor-pointer rounded-container bg-eval-black ring-1 ring-border-strong"
          onClick={click}
          role="img"
          aria-label={`Evaluation graph over ${Math.max(0, n - 1)} plies. Marked moves: ${labels.map((l) => `${l.text}${l.glyph} ${l.evalText}`).join("; ") || "none"}.`}
          data-testid="eval-graph"
        >
          {chart}
          <line x1={(xPct(ply) / 100) * W} x2={(xPct(ply) / 100) * W} y1={0} y2={H} className="stroke-accent" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        </svg>
        {labels.map((l) => (
          <span
            key={l.p}
            aria-hidden
            className={`pointer-events-none absolute -translate-y-full rounded-control bg-canvas px-1 font-mono text-caption whitespace-nowrap text-fg ${l.left > 70 ? "-translate-x-full" : ""}`}
            style={{ left: `${l.left}%`, top: `calc(${l.top}% - 6px)` }}
          >
            {l.text}
            <span className={l.glyphClass}>{l.glyph}</span> {l.evalText}
          </span>
        ))}
      </div>
      <figcaption className="flex justify-between font-mono text-caption tabular-nums text-fg-tertiary">
        <span>Move 1</span>
        <span>Move {Math.max(1, Math.ceil((n - 1) / 2))}</span>
      </figcaption>
    </figure>
  );
}
