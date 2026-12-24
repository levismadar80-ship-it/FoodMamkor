// @ts-check
/**
 * Module:   ComparisonTable
 * Purpose:  Two options compared topic by topic, in a plain table of three
 *           columns on a phone too. The mark sits on whichever side is
 *           stronger in that topic, so a row can go against us.
 * Touches:  nothing: a static component, words by props.
 * Does NOT: own any words, or list data (orders, users): that is another table.
 * Related:  app/[locale]/join/instagram/page.js (its first user).
 * History:  MEH-4574 (creation, 24/12/2026: three columns, as Shopify and
 *           Slack draw theirs on a phone too, Sapir «מה עושות החברות
 *           הגדולות»; in ui/ the same day, for every page that compares).
 */
import { Check } from "@phosphor-icons/react/ssr";

const CELL = "px-2.5 py-3 text-start align-top sm:px-5 sm:py-4";

/**
 * One side of a topic. The stronger side is tinted and says so under its text,
 * so the first lines of both sides stay level.
 * @param {{ text: string, wins: boolean, stronger: string }} props
 */
function ComparisonCell({ text, wins, stronger }) {
  return (
    <td className={`${CELL} text-text ${wins ? "bg-primary/[0.07]" : ""}`}>
      <span className="block">{text}</span>
      {wins && (
        <span className="mt-1 flex items-center gap-1 text-sm font-semibold text-primary" data-testid="comparison-mark">
          <Check size={14} weight="bold" aria-hidden="true" />
          {stronger}
        </span>
      )}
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
export default function ComparisonTable({ labelledBy, columns, rows, stronger }) {
  return (
    <table
      aria-labelledby={labelledBy}
      className="w-full table-fixed border-separate border-spacing-0 border border-border bg-surface-card text-[0.9375rem] leading-normal sm:text-base sm:leading-relaxed"
      data-testid="comparison-table"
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
          <tr key={row.key} className="[&>*]:border-t [&>*]:border-border" data-testid="comparison-row" data-wins={row.wins ?? "none"}>
            <th scope="row" className={`${CELL} font-normal text-fg-muted`}>{row.topic}</th>
            <ComparisonCell text={row.other} wins={row.wins === "other"} stronger={stronger} />
            <ComparisonCell text={row.ours} wins={row.wins === "ours"} stronger={stronger} />
          </tr>
        ))}
      </tbody>
    </table>
  );
}
