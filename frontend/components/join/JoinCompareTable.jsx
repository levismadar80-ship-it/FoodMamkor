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
 *           השוואה מספיק טובה»; same evening: rules in place of a box and
 *           check marks, Sapir «בצורה יותר יפה ופחות ai»).
 *
 * ARIA table roles on divs, not a <table>: on a phone the topic is a line of
 * its own over the two cells, and a <tr> laid out as a grid loses its row
 * semantics in some browsers.
 */
const ROW = "grid grid-cols-2 gap-x-5 sm:grid-cols-[2fr_3fr_3fr] sm:gap-x-8";

/**
 * One side of a topic. The rule over it is the mark: thick and green over the
 * stronger side, so the words keep the full width of the cell on a phone.
 * @param {{ text: string, wins: boolean, stronger: string }} props
 */
function ComparisonCell({ text, wins, stronger }) {
  return (
    <div role="cell" className={`relative border-t border-text/20 pt-2.5 leading-relaxed text-pretty sm:pb-8 sm:pt-3 ${wins ? "font-medium text-text" : "text-text/75"}`}>
      {wins && (
        <>
          <span aria-hidden="true" className="absolute inset-x-0 -top-0.5 h-[3px] bg-primary" data-testid="join-compare-mark" />
          <span className="sr-only">{stronger}: </span>
        </>
      )}
      {text}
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
    <div role="table" aria-labelledby={labelledBy} data-testid="join-compare">
      {/* The names stay in view under the site header: seven topics scroll past them on a phone. */}
      <div role="rowgroup" className="sticky top-[var(--chrome-top,82px)] z-10 bg-background">
        <div role="row" className={`${ROW} border-b-2 border-text py-3 text-lg font-bold leading-snug text-text`}>
          <span role="columnheader" className="max-sm:sr-only">{columns.topic}</span>
          <span role="columnheader">{columns.other}</span>
          <span role="columnheader" className="text-primary">{columns.ours}</span>
        </div>
      </div>
      {/* Room under the header, so its heavy rule does not cover the first row's mark. */}
      <div role="rowgroup" className="pb-2 sm:pt-5">
        {rows.map((row) => (
          <div key={row.key} role="row" className={`${ROW} pt-6 sm:pt-0`} data-testid="join-compare-row" data-wins={row.wins ?? "none"}>
            <div role="rowheader" className="col-span-2 mb-2.5 font-semibold text-text sm:col-span-1 sm:mb-0 sm:border-t sm:border-text/20 sm:pb-8 sm:pt-3">
              {row.topic}
            </div>
            <ComparisonCell text={row.other} wins={row.wins === "other"} stronger={stronger} />
            <ComparisonCell text={row.ours} wins={row.wins === "ours"} stronger={stronger} />
          </div>
        ))}
      </div>
    </div>
  );
}
