// @ts-check
"use client";
/**
 * Module:   GuideDetails
 * Purpose:  A guide section closed by default («לסקרנים»), so a long guide
 *           stays short for most readers (Sapir 9/12/2026). Opens by itself
 *           when the page is reached with its id in the address (#id), so a
 *           link from elsewhere lands on the open section.
 * Touches:  none.
 * Related:  frontend/components/GuideArticle.jsx (the `details` block).
 */
import { CaretDown } from "@phosphor-icons/react";
import { useOpenOnHash } from "@/lib/use-open-on-hash";
import { surfaceLook } from "@/components/ui/surface-look";

/** @param {{ id?: string, summary: import("react").ReactNode, children: import("react").ReactNode }} props */
export default function GuideDetails({ id, summary, children }) {
  const ref = useOpenOnHash(id ? [id] : []);
  return (
    <details ref={ref} id={id} className={`${surfaceLook("white", "row")} group/guide mt-8 mb-4 px-4 py-3`} data-testid="guide-details">
      <summary data-testid="guide-details-summary" className="relative -my-2 md:-my-1 flex cursor-pointer list-none items-center justify-between gap-4 py-2 md:py-1 font-headline-md text-lg font-bold text-text [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">{summary}</span>
        <CaretDown aria-hidden="true" size={18} weight="bold" className="shrink-0 text-primary transition-transform group-open/guide:rotate-180" />
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}
