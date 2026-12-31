// @ts-check
/**
 * Module:   ui/StatNumber
 * Purpose:  A counter or a sum with its small label above: one size, one ink.
 * Used by:  dashboard and admin screens.
 * Does NOT: format the number (the caller passes it ready). Not for a
 *           product's price, a pickup code, a step number (ui/StepNumber), a
 *           page title (ui/PageTitle), a printed page or a rating
 *           (ui/RatingCompact). Draws no box: that is ui/Card.
 * History:  MEH-4467 (28/12/2026)
 */

/**
 * @param {{
 *   label: import("react").ReactNode,
 *   value: import("react").ReactNode,
 *   note?: import("react").ReactNode,
 *   as?: "div" | "dl",
 *   valueTestId?: string,
 *   className?: string,
 * }} props `as="dl"` pairs the label and the number for a screen reader. It is
 * a whole list of one, so it does not go inside another <dl>. `note` is the
 * small line under the number. `className` is place and width only.
 */
export default function StatNumber({ label, value, note, as = "div", valueTestId, className = "" }) {
  const isList = as === "dl";
  const Root = isList ? "dl" : "div";
  const Label = isList ? "dt" : "div";
  const Value = isList ? "dd" : "div";
  const hasNote = note !== undefined && note !== null && note !== false && note !== "";
  return (
    <Root className={className || undefined}>
      <Label className="text-sm text-fg-muted">{label}</Label>
      <Value className="font-headline-lg text-2xl font-bold text-primary tabular-nums" data-testid={valueTestId}>
        {value}
      </Value>
      {hasNote && <Value className="mt-1 text-xs text-fg-muted">{note}</Value>}
    </Root>
  );
}
