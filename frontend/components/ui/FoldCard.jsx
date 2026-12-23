// @ts-check
"use client";

/**
 * Module:   FoldCard
 * Purpose:  A card that is one row until it is tapped: the row says what is
 *           inside and its state now, the rest opens under it. For a tool an
 *           owner needs now and then, on a screen she opens every day
 *           (MEH-4467, the dashboard home: «מצב העסק כרגע», the customer
 *           questions).
 * States:   closed (default) / open. An address ending in one of `hashes`
 *           opens it and brings it into view, on arrival and on a later tap of a plain
 *           `<a href="#…">` (a router Link to the same page fires no
 *           `hashchange`, so it opens nothing).
 * Does NOT: unmount what is inside while closed (a half-filled form keeps its
 *           values, and the browser's find-in-page can open it), or remember
 *           the choice between visits.
 * Related:  components/GuideDetails.jsx (the same hash rule for a guide
 *           section, with a text heading) · components/EditAccordionCard.jsx
 *           (the edit tab's cards: one open at a time, a required/optional chip).
 * History:  MEH-4467 (creation).
 */

import { useEffect, useRef } from "react";
import { CaretDown } from "@phosphor-icons/react";

/** @type {readonly string[]} */
const NO_HASHES = [];

/**
 * @param {{ summary: import("react").ReactNode, children: import("react").ReactNode, id?: string, hashes?: readonly string[], "data-testid"?: string }} props
 *   summary: the row. Phrasing content and one heading only (it sits in <summary>).
 *   hashes: a constant array of the ids a link may point at.
 */
export default function FoldCard({ summary, children, id, hashes = NO_HASHES, "data-testid": testId }) {
  const ref = useRef(/** @type {HTMLDetailsElement | null} */ (null));
  useEffect(() => {
    if (hashes.length === 0) return undefined;
    const openIfTarget = () => {
      if (!ref.current || !hashes.includes(window.location.hash.slice(1))) return;
      ref.current.open = true;
      ref.current.scrollIntoView({ block: "start" });
    };
    openIfTarget();
    window.addEventListener("hashchange", openIfTarget);
    return () => window.removeEventListener("hashchange", openIfTarget);
  }, [hashes]);
  return (
    <details ref={ref} id={id} data-testid={testId} className="group/fold bg-surface border border-border rounded-lg mb-4 scroll-mt-36">
      <summary className="flex items-center justify-between gap-3 min-h-touch px-4 py-3 cursor-pointer list-none rounded-lg focus-ring [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">{summary}</span>
        <CaretDown
          size={18}
          aria-hidden="true"
          className="shrink-0 text-primary transition-transform group-open/fold:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
  );
}
