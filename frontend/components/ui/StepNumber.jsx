// @ts-check
/**
 * Module:   ui/StepNumber
 * Purpose:  The number of a real step (1, 2, 3) in a small light-green circle,
 *           the same on every screen that numbers its steps.
 * Does NOT: lay the steps out. Plain sentences in a numbered list are
 *           offer-detail/HowSteps, which uses this; steps on one line with a
 *           dot each are ui/Timeline. Not for things that are not steps: a
 *           number there says "do this in order" when nothing is in order
 *           (the parts of a form, the parts of the price calculator).
 * Related:  eslint-rules/design-system.mjs `no-html-step-number` ·
 *           docs/DESIGN.md «Step numbers».
 * History:  creation, seven hand-made circles in four looks (Refs MEH-4467).
 */

/**
 * @param {{ n: number | string, spoken?: boolean }} props
 *   `spoken`: a screen reader says the number too. Leave it off inside a list
 *   that already counts, or beside a title that is read in order.
 */
export default function StepNumber({ n, spoken = false }) {
  return (
    <span
      aria-hidden={spoken ? undefined : "true"}
      className="numeric grid h-7 w-7 shrink-0 place-items-center rounded-full bg-green-50 text-base font-bold text-primary"
    >
      {n}
    </span>
  );
}
