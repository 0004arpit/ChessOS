import type { GameReport, SideSummary } from "@chessus/core";

const ROWS: { key: keyof SideSummary["counts"]; label: string; className: string }[] = [
  // Word first, glyph after, hue only for classes worth attention (DESIGN.md §8).
  { key: "book", label: "Book", className: "text-fg-secondary" },
  { key: "best", label: "Best ★", className: "text-move-best" },
  { key: "excellent", label: "Excellent", className: "text-fg-secondary" },
  { key: "good", label: "Good", className: "text-fg-secondary" },
  { key: "inaccuracy", label: "Inaccuracy ?!", className: "text-move-inaccuracy" },
  { key: "mistake", label: "Mistake ?", className: "text-move-mistake" },
  { key: "blunder", label: "Blunder ??", className: "text-move-blunder" },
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
    <div className="rounded-container border border-border" data-testid="summary-card">
      <table className="w-full text-body-sm">
        <caption className="sr-only">Accuracy and move classification counts per player</caption>
        <thead className="bg-surface">
          <tr className="text-label text-fg-secondary">
            <th scope="col" className="px-3 py-2 text-left font-medium">
              <span className="sr-only">Measure</span>
            </th>
            <th scope="col" className="max-w-32 truncate px-3 py-2 text-right font-medium">
              {names.white}
            </th>
            <th scope="col" className="max-w-32 truncate px-3 py-2 text-right font-medium">
              {names.black}
            </th>
          </tr>
        </thead>
        <tbody className="font-mono tabular-nums">
          <tr className="border-b border-border">
            <th scope="row" className="px-3 py-2 text-left font-sans font-medium text-fg">
              Accuracy %
            </th>
            <td className="px-3 py-2 text-right text-h3" data-testid="accuracy-white">
              {fmt(accuracyWhite, "%", 1)}
            </td>
            <td className="px-3 py-2 text-right text-h3" data-testid="accuracy-black">
              {fmt(accuracyBlack, "%", 1)}
            </td>
          </tr>
          <tr className="border-b border-border">
            <th scope="row" className="px-3 py-1.5 text-left font-sans font-normal text-fg-secondary">
              ACPL
            </th>
            <td className="px-3 py-1.5 text-right" data-testid="acpl-white">
              {fmt(report.white.acpl)}
            </td>
            <td className="px-3 py-1.5 text-right" data-testid="acpl-black">
              {fmt(report.black.acpl)}
            </td>
          </tr>
          {ROWS.map((r) => (
            <tr key={r.key}>
              <th scope="row" className={`px-3 py-1 text-left font-sans font-normal ${r.className}`}>
                {r.label}
              </th>
              <td className="px-3 py-1 text-right">{report.white.counts[r.key]}</td>
              <td className="px-3 py-1 text-right">{report.black.counts[r.key]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
