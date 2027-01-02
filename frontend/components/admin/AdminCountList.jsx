// @ts-check
/**
 * Module:   AdminCountList
 * Purpose:  An analytics card that counts one thing by kind: a title, what it
 *           counts, the total, and a line per kind. Nothing counted: one sentence.
 * Used by:  AdminProductDiscounts.jsx · AdminSiteOrders.jsx
 * History:  MEH-4821 (creation, 2/1/2027).
 */
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";

/** @param {{ title: string, hint: string, empty?: string | null, total: import("react").ReactNode, rows: { key: string, name: string, count: number }[], note?: import("react").ReactNode, testId: string }} props */
export default function AdminCountList({ title, hint, empty = null, total, rows, note = null, testId }) {
  return (
    <Card padding="lg" data-testid={testId}>
      <Heading level={2} size={4} variant="sans">{title}</Heading>
      <p className="mb-3 mt-1 text-xs text-muted">{hint}</p>
      {empty ? <p className="text-sm text-muted">{empty}</p> : (
        <>
          <p className="mb-3 text-sm">{total}</p>
          <ul className="space-y-1.5 text-sm">
            {rows.map(({ key, name, count }) => (
              <li key={key} className="flex justify-between gap-3 border-b border-border pb-1.5">
                <span>{name}</span>
                <span className="shrink-0 text-muted">{count}</span>
              </li>
            ))}
          </ul>
          {note && <p className="mt-3 text-xs text-muted">{note}</p>}
        </>
      )}
    </Card>
  );
}
