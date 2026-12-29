// @ts-check
/**
 * Module:   ui/FactList
 * Purpose:  Facts or sums as name and value rows, a <dl>.
 * Used by:  order totals, billing statements, the price breakdown, the kashrut
 *           certificate reading.
 * Does NOT: format a value. Not questions with long answers (FaqRow), and not
 *           a number that stands alone (ui/StatNumber). Draws no box.
 * History:  MEH-4467 (28/12/2026)
 */

/**
 * @typedef {{
 *   key: string,
 *   term: import("react").ReactNode,
 *   value: import("react").ReactNode,
 *   testId?: string,
 *   total?: boolean,
 * }} Fact
 */

/**
 * @param {{
 *   rows: Fact[],
 *   layout?: "ends" | "above",
 *   className?: string,
 *   testId?: string,
 * }} props `ends`: name at the start, value at the end. `above`: name over
 * value. A `total` row is bold, under a line. A row's `testId` is on its value.
 * A live region goes around the list, not on it: a role on a <dl> drops the
 * pairing. `className` is place and width only.
 */
export default function FactList({ rows, layout = "ends", className = "", testId }) {
  if (rows.length === 0) return null;
  const ends = layout !== "above";
  return (
    <dl className={`space-y-1 text-sm ${className}`.trim()} data-testid={testId}>
      {rows.map(({ key, term, value, testId: valueTestId, total }, i) => (
        <div
          key={key}
          className={[
            ends ? "flex items-baseline justify-between gap-3" : "",
            total ? "font-bold" : "",
            // Nothing to separate when the total is the only thing above it.
            total && i > 0 ? "border-t border-border pt-2" : "",
          ].filter(Boolean).join(" ") || undefined}
        >
          <dt className={total ? "text-text" : "text-fg-muted"}>{term}</dt>
          <dd className={`tabular-nums text-text ${ends ? "min-w-0 text-end break-words" : "break-words"}`} data-testid={valueTestId}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
