// @ts-check
/**
 * Module:   JoinCompareTable
 * Purpose:  One comparison on /join/instagram: what a business already has
 *           (one column) and Mehamakor (the other), topic by topic. The mark
 *           sits on whichever side is stronger in that topic, so a row can go
 *           against us. The last row says what each side suits.
 * Touches:  nothing: a static component, words by props.
 * Does NOT: own the words (join.instagram.* in messages) or draw the short
 *           blocks on /join and /join/tools (JoinCompare.jsx).
 * Related:  app/[locale]/join/instagram/page.js (its only user).
 * History:  MEH-4574 (creation, 24/12/2026; same day: a mark on one side per
 *           row in place of a check on every Mehamakor cell, Sapir «זה לא
 *           השוואה מספיק טובה»).
 *
 * ARIA table roles on divs, not a <table>: on a phone the topic is a line of
 * its own over the two cells, and a <tr> laid out as a grid loses its row
 * semantics in some browsers.
 */
import { CheckCircle } from "@phosphor-icons/react/ssr";

const ROW = "grid grid-cols-2 gap-x-4 sm:grid-cols-[2fr_3fr_3fr] sm:gap-x-6";

/** @param {{ text: string, wins: boolean, stronger: string, className?: string }} props */
function Side({ text, wins, stronger, className = "" }) {
  return (
    <div role="cell" className={`flex items-start gap-1.5 leading-relaxed ${wins ? "font-semibold text-text" : "text-text/80"} ${className}`}>
      {wins && (
        <CheckCircle size={20} weight="fill" className="mt-0.5 shrink-0 text-primary" role="img" aria-label={stronger} />
      )}
      <span className="text-pretty">{text}</span>
    </div>
  );
}

/**
 * @param {{
 *   labelledBy: string,
 *   columns: { topic: string, other: string, ours: string },
 *   rows: { key: string, topic: string, other: string, ours: string, wins: "other" | "ours" | null }[],
 *   stronger: string,
 * }} props
 */
export default function JoinCompareTable({ labelledBy, columns, rows, stronger }) {
  return (
    <div role="table" aria-labelledby={labelledBy} className="rounded-lg border border-border bg-surface-card" data-testid="join-compare">
      <div role="rowgroup">
        <div role="row" className={`${ROW} rounded-t-lg bg-background-alt px-4 py-3 font-bold text-text sm:px-6 sm:text-lg`}>
          <span role="columnheader" className="max-sm:sr-only">{columns.topic}</span>
          <span role="columnheader">{columns.other}</span>
          <span role="columnheader" className="text-primary">{columns.ours}</span>
        </div>
      </div>
      <div role="rowgroup">
        {rows.map((row) => (
          <div key={row.key} role="row" className={`${ROW} border-t border-border px-4 py-4 sm:px-6`} data-testid="join-compare-row" data-wins={row.wins ?? "none"}>
            <div role="rowheader" className="col-span-2 mb-1.5 text-sm font-medium text-fg-muted sm:col-span-1 sm:mb-0 sm:text-base sm:font-semibold sm:text-text">
              {row.topic}
            </div>
            <Side text={row.other} wins={row.wins === "other"} stronger={stronger} />
            <Side text={row.ours} wins={row.wins === "ours"} stronger={stronger} />
          </div>
        ))}
      </div>
    </div>
  );
}
