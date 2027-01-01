// @ts-check
/**
 * Module:   RatingDistribution
 * Purpose:  How many ratings gave each number of stars: one quiet bar per
 *           star, 5★ first (MEH-1337, no colours of their own MEH-1334).
 * Does NOT: decide when to show, count, or word the row (rowLabel).
 * Related:  components/ReviewsSection.jsx (reviews of the business) ·
 *           components/dashboard/RescueRatings.jsx (ratings of its bags)
 * History:  MEH-4467 (moved out of ReviewsSection unchanged)
 *
 * @param {{ counts: Record<string, number> | null, total: number, rowLabel: (stars: number, count: number) => string }} props
 */
export default function RatingDistribution({ counts, total, rowLabel }) {
  // MEH-4452: null = the counts are still on their way; the rows hold their
  // place unseen (the same five rows, so the same height).
  const pending = counts === null;
  // One width for the five rows, so the bars end together. From 100 ratings up
  // a fixed 1.25rem broke the number in two («12» over «04»).
  const digits = Math.max(2, ...Object.values(counts ?? {}).map((c) => String(Number(c) || 0).length));
  return (
    <ul
      className={`flex-1 min-w-0 max-w-xs space-y-1${pending ? " invisible" : ""}`}
      aria-hidden={pending || undefined}
      data-testid="rating-distribution"
    >
      {[5, 4, 3, 2, 1].map((n) => {
        const c = pending ? 0 : Number(counts[String(n)]) || 0;
        const pct = total > 0 ? Math.round((c / total) * 100) : 0;
        return (
          <li
            key={n}
            data-star={n}
            className="flex items-center gap-2 text-xs text-fg-muted"
            aria-label={rowLabel(n, c)}
          >
            <span className="w-2 text-center tabular-nums" aria-hidden="true">{n}</span>
            <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-border" aria-hidden="true">
              <span
                className="absolute inset-y-0 start-0 rounded-full bg-current text-accent"
                data-testid={`rating-bar-fill-${n}`}
                style={{ width: `${pct}%` }}
              />
            </span>
            <span className="min-w-5 shrink-0 text-end tabular-nums" style={{ width: `${digits}ch` }} aria-hidden="true" data-testid="rating-bar-count">{c}</span>
          </li>
        );
      })}
    </ul>
  );
}
