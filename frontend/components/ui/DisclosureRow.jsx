// @ts-check

/**
 * Module:   DisclosureRow
 * Purpose:  One closed row of a list that opens in place: a name, an optional
 *           quiet line under it and a caret, on a native <details>, so
 *           find-in-page still opens it and it works before JavaScript.
 * Does NOT: own the copy, remember what was open, or grow a list («הצגת עוד»
 *           is ui/ShowMore).
 * Related:  components/producer/OwnerGuidesCard.jsx (guide groups),
 *           components/producer/WhatsNewUpdates.jsx (months).
 * History:  survey 23/12/2026 topic 8 (creation): the second screen with the
 *           same row, so it moved here (MEH-3612, rule of two).
 */

import { CaretDown } from "@phosphor-icons/react";

/**
 * `className` places the row in its list (which borders it drops).
 *
 * @param {{ label: React.ReactNode, sub?: React.ReactNode, testId?: string, className?: string, children: React.ReactNode }} props
 */
export default function DisclosureRow({ label, sub, testId, className = "", children }) {
  return (
    <details data-testid={testId} className={`group border-t border-border ${className}`}>
      <summary className="flex items-center justify-between gap-3 py-3 min-h-touch cursor-pointer list-none [&::-webkit-details-marker]:hidden focus-ring">
        <span className="min-w-0">
          <span className="block font-semibold text-text">{label}</span>
          {sub ? <span className="block text-sm text-fg-muted">{sub}</span> : null}
        </span>
        <CaretDown size={18} className="shrink-0 text-primary transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      {children}
    </details>
  );
}
