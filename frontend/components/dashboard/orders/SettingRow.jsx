// @ts-check
"use client";

/**
 * Module:   SettingRow
 * Purpose:  One setting of the orders «הגדרות» tab as one row: what it is, what
 *           it is set to now, and the whole form under it once tapped. Rows of
 *           one subject share a card (SettingRows). Sapir 01/01/2027: the tab
 *           was eight open cards and nothing could be read from it.
 * Does NOT: unmount a closed row's form (an unsaved edit, and the browser's
 *           find-in-page, stay), or remember which row was open.
 * Related:  ui/DisclosureRow.jsx, ui/FoldCard.jsx (one fold that is a card of
 *           its own) · OrdersSections.jsx showCard (opens a row by its id)
 * History:  MEH-4821 (creation)
 */
import { useId } from "react";
import { CaretDown } from "@phosphor-icons/react";

import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";

/** @param {{ title: string, children: any, "data-testid"?: string }} props */
export function SettingRows({ title, children, "data-testid": testId }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-2" data-testid={testId}>
      <Heading level={2} size={4} variant="sans" id={id} className="font-bold">{title}</Heading>
      <Card className="py-0 divide-y divide-border">{children}</Card>
    </section>
  );
}

/**
 * @param {{ icon: import("react").ElementType, title: string, state?: string | null, open?: boolean, id?: string, children: any, "data-testid"?: string }} props
 *   state: what is set now, in a few words (null = not known yet).
 *   open: the first state, and again whenever the prop itself changes.
 */
export default function SettingRow({ icon: Icon, title, state = null, open = false, id, children, "data-testid": testId }) {
  return (
    <details open={open} id={id} data-testid={testId} className="scroll-mt-36">
      <summary className="flex items-center gap-3 min-h-touch py-3 cursor-pointer list-none focus-ring rounded-sm [&::-webkit-details-marker]:hidden">
        <Icon size={20} className="shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <Heading level={3} size={4} variant="sans" className="font-semibold">{title}</Heading>
          {state ? <span className="block text-sm text-fg-muted" data-testid={testId ? `${testId}-state` : undefined}>{state}</span> : null}
        </span>
        <CaretDown size={18} aria-hidden="true" className="shrink-0 text-primary transition-transform [details[open]>summary>&]:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="space-y-3 pb-4">{children}</div>
    </details>
  );
}
