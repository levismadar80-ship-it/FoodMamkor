// @ts-check
/**
 * Module:   ProgressBar
 * Purpose:  The one bar that fills: how much of something there is (towards a
 *           minimum, a goal, out of the largest row). It grows from the start
 *           edge, and moves when the share changes.
 * Does NOT: say the number: the words beside it do, so the bar is hidden from a
 *           screen reader, unless `label` makes it a progressbar of its own.
 * Related:  ui/SeedProgressMark.jsx (a group buy in the logo's seeds) ·
 *           OrderProgress.jsx (the steps of an order) · NavigationProgress.jsx
 *           (a page that loads). Owner check: one-owner-per-job.json.
 * History:  MEH-4821 (creation: eleven screens drew their own, in three heights
 *           and three track colours).
 */

const TONES = {
  default: { track: "h-2", fill: "bg-primary" },
  // Thin and gold, in a row of small text beside a star.
  rating: { track: "h-1.5", fill: "bg-current text-accent" },
};

/**
 * @param {{
 *   share: number,
 *   label?: string,
 *   tone?: keyof typeof TONES,
 *   className?: string,
 *   testId?: string,
 *   fillTestId?: string,
 * }} props share: 0 to 1; anything outside it is drawn as the nearest end.
 */
export default function ProgressBar({ share, label, tone = "default", className = "", testId, fillTestId }) {
  const filled = Math.min(1, Math.max(0, share || 0));
  const a11y = label
    ? { role: "progressbar", "aria-label": label, "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(filled * 100) }
    : { "aria-hidden": true };
  return (
    <span {...a11y} data-testid={testId} className={`block overflow-hidden rounded-full bg-border ${TONES[tone].track} ${className}`.trim()}>
      <span
        className={`block h-full origin-right ltr:origin-left rounded-full motion-safe:transition-transform motion-safe:duration-base motion-safe:ease-quart ${TONES[tone].fill}`}
        style={{ transform: `scaleX(${filled})` }}
        data-testid={fillTestId}
      />
    </span>
  );
}
