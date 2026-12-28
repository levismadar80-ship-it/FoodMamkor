// @ts-check
"use client";

/**
 * Module:   ui/SelectionBar
 * Purpose:  The bar shown while several rows are ticked: how many, «select
 *           all» / «clear», then the actions.
 * Used by:  no screen yet (ProductsBulkBar, OrdersBulkSelect, the bar in
 *           ProductOrganizer).
 * Does NOT: hold the selection, or decide which actions there are.
 * History:  MEH-4467 (28/12/2026)
 */

import Button from "./Button";

/**
 * @param {{
 *   text: import("react").ReactNode,
 *   onToggleAll?: () => void,
 *   toggleText?: string,
 *   children?: import("react").ReactNode,
 *   status?: import("react").ReactNode,
 *   testIds?: { bar?: string, count?: string, toggle?: string },
 *   className?: string,
 * }} props
 *   text: the count, read out when it changes. No onToggleAll, no toggle.
 *   status: the result of the last action, under the actions.
 */
export default function SelectionBar({ text, onToggleAll, toggleText, children, status, testIds = {}, className = "" }) {
  return (
    <div data-testid={testIds.bar} className={`rounded-md border border-border bg-background p-3 space-y-2 ${className}`.trim()}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" data-testid={testIds.count} className="text-sm font-medium text-text">
          {text}
        </p>
        {onToggleAll && (
          <Button size="sm" variant="text" onClick={onToggleAll} data-testid={testIds.toggle}>
            {toggleText}
          </Button>
        )}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      {status}
    </div>
  );
}
