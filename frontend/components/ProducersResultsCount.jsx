// @ts-check

/**
 * ProducersResultsCount — the count at the head of /producers' control line,
 * with its `·` separator (MEH-4709).
 *
 * Module:   ProducersResultsCount
 * Purpose:  Show «נמצאו N בתי עסק» (or the unfiltered count), and while a
 *           filtered list is still loading, hold the count's place with a bar.
 * Does NOT: compute the count or decide when the list is loading; the caller
 *           (ProducersClient.jsx) passes both.
 * Related:  ProducersClient.jsx (control line), Skeleton.jsx (the tone).
 *
 * Why the bar: the control line (count · search chip · «נקו הכל» · sort) is a
 * flex-wrap row. With no count while loading, chip + sort fit on one line at
 * 393px; with it, the sort wraps to a second one. So the count arriving, or
 * leaving on a refetch, moved the sort and the grid below by 34px (CLS 0.16,
 * producers.spec.ts:604, rule 44). The bar is about as wide as «נמצאו 6 בתי
 * עסק», so the line wraps the same way before and after. Static, in
 * SkeletonBlock's tone without its pulse: SkeletonBlock always pulses
 * (Skeleton.jsx, motion-safe:animate-pulse) and has no still option, and
 * LoadingGuard bars animate-pulse outside Skeleton.jsx, so a bar that must
 * stay still beside a count is hand-written here. w-24 (96px) holds a one- or
 * two-digit count.
 *
 * @param {{ text: string | null, loading: boolean, withDot: boolean }} props
 *   text: the count line, null when there is none to show;
 *   loading: a filtered list is on its way (its count is not known yet);
 *   withDot: removable chips follow on the line, so a `·` separates them.
 */
export default function ProducersResultsCount({ text, loading, withDot }) {
  const slot = !text && loading;
  return (
    <>
      {text && <span className="text-fg-muted" data-testid="producers-results-counter">{text}</span>}
      {slot && (
        <span
          aria-hidden="true"
          className="inline-block h-4 w-24 rounded bg-border/60"
          data-testid="producers-results-counter-slot"
        />
      )}
      {(text || slot) && withDot && <span aria-hidden="true" className="text-border">·</span>}
    </>
  );
}
