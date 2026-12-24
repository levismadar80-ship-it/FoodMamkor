// @ts-check
/**
 * Module:   ui/StepNumber
 * Purpose:  The number of a real step (1, 2, 3) in a small light-green circle,
 *           the same on every screen that numbers its steps.
 * Does NOT: lay the steps out. Plain sentences in a numbered list are
 *           offer-detail/HowSteps, which uses this; steps on one line with a
 *           dot each are ui/Timeline. Not for things that are not steps: a
 *           number there says "do this in order" when nothing is in order.
 * Related:  eslint-rules/design-system.mjs `no-html-step-number` ·
 *           docs/DESIGN.md «Step numbers».
 * History:  creation, seven hand-made circles in four looks (Refs MEH-4467).
 */

const SIZE = {
  /** Beside a line or a heading. */
  md: "h-7 w-7 text-base",
  /** Beside a small title in a form or a row that opens. */
  sm: "h-6 w-6 text-xs",
};

/**
 * @param {{ n: number | string, size?: "sm" | "md", spoken?: boolean }} props
 *   `spoken`: a screen reader says the number too. Leave it off inside a list
 *   that already counts, or beside a title that is read in order.
 */
export default function StepNumber({ n, size = "md", spoken = false }) {
  return (
    <span
      aria-hidden={spoken ? undefined : "true"}
      className={`numeric grid shrink-0 place-items-center rounded-full bg-green-50 font-bold text-primary ${SIZE[size]}`}
    >
      {n}
    </span>
  );
}
