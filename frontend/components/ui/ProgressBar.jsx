// @ts-check
/**
 * Module:   ui/ProgressBar
 * Purpose:  How far along something is, as one bar: 8px high, fully round.
 *           The screen says the numbers and the tone, never the colour.
 * Used by:  group-buy joins, the billing goal and year, traffic and AI rows,
 *           insights cities, the presence check.
 * Does NOT: write the number beside the bar, or draw segments or steps
 *           (PasswordStrength, OwnerWelcomeCard). Not the logo's seeds
 *           (ui/SeedProgressMark) nor the loading bar (NavigationProgress).
 * History:  MEH-4467 (28/12/2026)
 */

const PERCENT = 100;
const TONES = {
  primary: "bg-primary",
  accent: "bg-current text-accent",
  quiet: "bg-primary/40",
};

/**
 * @param {{
 *   value: number,
 *   max?: number,
 *   tone?: "primary" | "accent" | "quiet",
 *   label?: string,
 *   className?: string,
 *   testId?: string,
 *   fillTestId?: string,
 * }} props `label` makes it a progressbar a screen reader hears. Leave it out
 * when the text beside the bar already says the number: the bar is then hidden
 * from screen readers. `className` is place and width only.
 */
export default function ProgressBar({ value, max = 100, tone = "primary", label, className = "", testId, fillTestId }) {
  const now = max > 0 ? Math.min(max, Math.max(0, Number(value) || 0)) : 0;
  // Multiplied first: 57 / 100 * 100 is 56.99999999999999.
  const percent = max > 0 ? (now * PERCENT) / max : 0;
  const a11y = label
    ? { role: "progressbar", "aria-label": label, "aria-valuenow": now, "aria-valuemin": 0, "aria-valuemax": max }
    : { "aria-hidden": true };
  // Spans, so the bar is legal inside a button, a link or a paragraph. The fill
  // is a block in the writing direction: it grows from the right in Hebrew.
  return (
    <span {...a11y} data-testid={testId} className={`block h-2 overflow-hidden rounded-full bg-border ${className}`.trim()}>
      <span
        data-testid={fillTestId}
        className={`block h-full rounded-full motion-safe:transition-[width] motion-safe:duration-300 ${TONES[tone] ?? TONES.primary}`}
        style={{ width: `${percent}%` }}
      />
    </span>
  );
}
