"use client";

import { type MouseEvent, useMemo, useRef } from "react";
import { type MoveClass, formatEval, moveClassFromCode, winPercentFromEval } from "@chessos/core";

const W = 800;
const H = 140;

const DOT: Partial<Record<MoveClass, string>> = {
  inaccuracy: "#facc15",
  mistake: "#fb923c",
  blunder: "#ef4444",
};

/** White-advantage area chart over plies. Click anywhere to jump to the nearest ply. */
export function EvalGraph({
  evals,
  classes,
  ply,
  onSelect,
}: {
  evals: number[];
  classes: number[];
  ply: number;
  onSelect: (ply: number) => void;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const n = evals.length;
  const x = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * W);

  // The curve and the move-class dots depend only on the analysis, not on the current ply,
  // so stepping through moves re-renders just the cursor line.
  const chart = useMemo(() => {
    const xs = (i: number) => (evals.length <= 1 ? 0 : (i / (evals.length - 1)) * W);
    const y = (e: number) => (1 - winPercentFromEval(e) / 100) * H;
    const line = evals.map((e, i) => `${i ? "L" : "M"}${xs(i).toFixed(1)},${y(e).toFixed(1)}`).join(" ");
    const area = `${line} L${W},${H} L0,${H} Z`;
    const dots = classes.map((c, i) => {
      const cls = moveClassFromCode(c);
      const color = DOT[cls];
      if (!color) return null;
      const e = evals[i + 1]!;
      return (
        <circle key={i} cx={xs(i + 1)} cy={y(e)} r={4} fill={color} stroke="#171717" strokeWidth={1}>
          <title>{`Ply ${i + 1}: ${cls} (${formatEval(e)})`}</title>
        </circle>
      );
    });
    return (
      <>
        <path d={area} fill="#e5e5e5" />
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="#737373" strokeDasharray="4 4" strokeWidth={1} />
        <path d={line} fill="none" stroke="#a3a3a3" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        {dots}
      </>
    );
  }, [evals, classes]);

  function click(ev: MouseEvent<SVGSVGElement>) {
    const r = ref.current?.getBoundingClientRect();
    if (!r || n === 0) return;
    const frac = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
    onSelect(Math.round(frac * (n - 1)));
  }

  return (
    <svg
      ref={ref}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className="h-36 w-full cursor-pointer rounded bg-neutral-800"
      onClick={click}
      role="img"
      aria-label="Evaluation graph"
      data-testid="eval-graph"
    >
      {chart}
      <line x1={x(ply)} x2={x(ply)} y1={0} y2={H} stroke="#38bdf8" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
