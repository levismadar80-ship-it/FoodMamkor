// @ts-check
/**
 * Module:   PlanTable
 * Purpose:  Two price plans side by side, line by line: a name on top of each
 *           column, and a price that can stand out.
 * Does NOT: own any words, mark a winner (ui/ComparisonTable does), or list
 *           data (ui/DataTable does).
 * Related:  app/[locale]/join/pricing/page.js (its first user).
 * History:  MEH-4467 (creation, 02/01/2027: the table moved here from the
 *           pricing page as it was).
 */

const LINE = "border-t border-border px-3 py-3 align-top";

/**
 * @param {{
 *   names: [string, string],
 *   rows: { key: string, label: string, first: string, second: string, big?: boolean }[],
 *   "data-testid"?: string,
 * }} props
 *   big: a price, drawn large.
 */
export default function PlanTable({ names, rows, "data-testid": testId }) {
  return (
    <table className="w-full table-fixed border-separate border-spacing-0 overflow-hidden rounded-lg border border-border bg-surface-card text-start" data-testid={testId}>
      <thead>
        <tr>
          <td className="w-[30%]" />
          {names.map((name) => <th key={name} scope="col" className="px-3 pb-3 pt-4 text-start text-lg font-bold">{name}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ key, label, first, second, big }) => {
          const cell = `${LINE} ${big ? "text-2xl font-bold" : "leading-snug"}`;
          return (
            <tr key={key}>
              <th scope="row" className={`${LINE} text-start text-sm font-medium text-fg-muted`}>{label}</th>
              <td className={cell}>{first}</td>
              <td className={cell}>{second}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
