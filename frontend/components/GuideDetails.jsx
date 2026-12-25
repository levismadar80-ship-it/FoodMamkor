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
import { useEffect, useRef } from "react";

/** @param {{ id?: string, summary: import("react").ReactNode, children: import("react").ReactNode }} props */
export default function GuideDetails({ id, summary, children }) {
  const ref = useRef(/** @type {HTMLDetailsElement | null} */ (null));
  useEffect(() => {
    if (!id) return undefined;
    const openIfTarget = () => {
      if (window.location.hash === `#${id}` && ref.current) {
        ref.current.open = true;
        ref.current.scrollIntoView({ block: "start" });
      }
    };
    openIfTarget();
    window.addEventListener("hashchange", openIfTarget);
    return () => window.removeEventListener("hashchange", openIfTarget);
  }, [id]);
  return (
    <details ref={ref} id={id} className="mt-8 mb-4 rounded-md border border-border bg-surface-card px-4 py-3" data-testid="guide-details">
      <summary className="relative -my-2 md:-my-0.5 py-2 md:py-0.5 cursor-pointer font-headline-md text-lg font-bold text-primary-dark">{summary}</summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}
