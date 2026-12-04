import type { GameReport, SideSummary } from "@chessus/core";

const ROWS: { key: keyof SideSummary["counts"]; label: string; className: string }[] = [
  { key: "book", label: "Book", className: "text-neutral-500" },
  { key: "best", label: "Best", className: "text-emerald-400" },
  { key: "excellent", label: "Excellent", className: "text-emerald-300" },
  { key: "good", label: "Good", className: "text-neutral-300" },
  { key: "inaccuracy", label: "Inaccuracy", className: "text-yellow-300" },
  { key: "mistake", label: "Mistake", className: "text-orange-400" },
  { key: "blunder", label: "Blunder", className: "text-red-400" },
];

export function SummaryCard({
  report,
  accuracyWhite,
  accuracyBlack,
  names,
}: {
  report: GameReport;
  accuracyWhite: number | null;
  accuracyBlack: number | null;
  names: { white: string; black: string };
}) {
  const fmt = (n: number | null, suffix = "", digits = 0) => (n === null ? "—" : `${n.toFixed(digits)}${suffix}`);
  return (
    <div className="rounded-lg border border-neutral-800 p-4 text-sm" data-testid="summary-card">
      <table className="w-full">
        <thead>
          <tr className="text-xs text-neutral-500">
            <th />
            <th className="truncate pb-2 text-right font-medium">{names.white}</th>
            <th className="truncate pb-2 text-right font-medium">{names.black}</th>
          </tr>
        </thead>
        <tbody>
          <tr className="text-base font-semibold">
            <td>Accuracy</td>
            <td className="text-right" data-testid="accuracy-white">
              {fmt(accuracyWhite, "%", 1)}
            </td>
            <td className="text-right" data-testid="accuracy-black">
              {fmt(accuracyBlack, "%", 1)}
            </td>
          </tr>
          <tr>
            <td className="text-neutral-400">ACPL</td>
            <td className="text-right" data-testid="acpl-white">
              {fmt(report.white.acpl)}
            </td>
            <td className="text-right" data-testid="acpl-black">
              {fmt(report.black.acpl)}
            </td>
          </tr>
          {ROWS.map((r) => (
            <tr key={r.key}>
              <td className={r.className}>{r.label}</td>
              <td className="text-right tabular-nums">{report.white.counts[r.key]}</td>
              <td className="text-right tabular-nums">{report.black.counts[r.key]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
