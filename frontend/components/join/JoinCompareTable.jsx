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
 *           השוואה מספיק טובה»; same evening: a plain three-column
 *           table, as Shopify and Slack draw theirs on a phone too, Sapir
 *           «מה עושות החברות הגדולות»).
 */
import { Check } from "@phosphor-icons/react/ssr";

const CELL = "px-2 py-3 text-start align-top sm:px-5 sm:py-4";

/**
 * One side of a topic. The stronger side says so in a word over its text.
 * @param {{ text: string, wins: boolean, stronger: string }} props
 */
function ComparisonCell({ text, wins, stronger }) {
  return (
    <td className={`${CELL} ${wins ? "font-medium text-text" : "text-text/75"}`}>
      {wins && (
        <span className="mb-0.5 flex items-center gap-1 text-sm font-semibold text-primary" data-testid="join-compare-mark">
          <Check size={14} weight="bold" aria-hidden="true" />
          {stronger}
        </span>
      )}
      {text}
    </td>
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
    <table
      aria-labelledby={labelledBy}
      className="w-full table-fixed border-separate border-spacing-0 border border-border bg-surface-card text-[0.9375rem] leading-normal sm:text-base sm:leading-relaxed"
      data-testid="join-compare"
    >
      {/* The names stay in view under the site header while the topics scroll past. */}
      <thead>
        <tr className="font-semibold text-text [&>th]:sticky [&>th]:top-[var(--chrome-top,82px)] [&>th]:z-10 [&>th]:bg-background-alt">
          <th scope="col" className={`${CELL} w-[24%]`}>{columns.topic}</th>
          <th scope="col" className={CELL}>{columns.other}</th>
          <th scope="col" className={CELL}>{columns.ours}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="[&>*]:border-t [&>*]:border-border" data-testid="join-compare-row" data-wins={row.wins ?? "none"}>
            <th scope="row" className={`${CELL} font-semibold text-text`}>{row.topic}</th>
            <ComparisonCell text={row.other} wins={row.wins === "other"} stronger={stronger} />
            <ComparisonCell text={row.ours} wins={row.wins === "ours"} stronger={stronger} />
          </tr>
        ))}
      </tbody>
    </table>
  );
}
