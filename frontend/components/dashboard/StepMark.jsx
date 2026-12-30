// @ts-check
/**
 * Module:   StepMark
 * Purpose:  The sign in front of a step in a «what is left» list: a full
 *           green tick when done, an empty circle when not. A step with no
 *           sign read as part of the done step above it (visual review of
 *           PR 8379, 30/12/2026).
 * Does NOT: say it to a screen reader: the row writes «הושלם» / «עדיין חסר».
 * Related:  ProfileCompletenessCard.jsx, orders/OrderSetupChecklist.jsx
 * History:  MEH-4467 (creation; the two lists drew the same state differently)
 */
import { CheckCircle, Circle } from "@phosphor-icons/react";

/** @param {{ done: boolean }} props */
export default function StepMark({ done }) {
  return done ? (
    <CheckCircle size={20} weight="fill" aria-hidden="true" data-testid="step-done" className="shrink-0 text-primary" />
  ) : (
    <Circle size={20} aria-hidden="true" data-testid="step-left" className="shrink-0 text-fg-muted" />
  );
}
