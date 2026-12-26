// @ts-check
"use client";

/**
 * Module:   PeriodStepper
 * Purpose:  One period on screen with a step back and a step forward around
 *           its name: the owner's orders calendar and «סיכום החודש».
 * Does NOT: know what a period is, or move it. The caller gives the name and
 *           the two handlers; no `onNext` = there is nothing after this one,
 *           and the button stays in its place, disabled.
 * Related:  OrdersCalendar.jsx, OrderMonthCard.jsx, ui/IconButton.jsx
 * History:  MEH-3962 follow-up (creation, 25/12/2026, out of OrdersCalendar)
 */

import { CaretLeft, CaretRight } from "@phosphor-icons/react";
import IconButton from "@/components/ui/IconButton";

const STEP_CLASS = "text-text disabled:opacity-50 disabled:cursor-default";

/** @param {{ previousLabel: string, nextLabel: string, onPrevious: () => void, onNext?: () => void, testId: string, children: import("react").ReactNode }} props */
export default function PeriodStepper({ previousLabel, nextLabel, onPrevious, onNext, testId, children }) {
  return (
    <>
      <IconButton label={previousLabel} onClick={onPrevious} className={STEP_CLASS} data-testid={`${testId}-prev`}>
        <CaretRight size={20} aria-hidden="true" className="ltr:rotate-180" />
      </IconButton>
      <span className="flex-1 text-center font-semibold text-text" aria-live="polite" data-testid={testId}>
        {children}
      </span>
      <IconButton label={nextLabel} onClick={onNext} disabled={!onNext} className={STEP_CLASS} data-testid={`${testId}-next`}>
        <CaretLeft size={20} aria-hidden="true" className="ltr:rotate-180" />
      </IconButton>
    </>
  );
}
