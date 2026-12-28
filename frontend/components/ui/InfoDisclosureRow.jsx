// @ts-check
"use client";
/**
 * Module:   InfoDisclosureRow
 * Purpose:  One row of a facts list: icon, title and a one-line summary. On a
 *           phone a tap opens the full details under it; from lg the details
 *           are always open and there is nothing to tap.
 * Does NOT: keep the open state (the caller owns it, so a link to the row can
 *           open it), read the screen width (CSS only: the server HTML is
 *           right on every width), or draw the lines between the rows.
 * Related:  app/[locale]/producer/[id]/components/BusinessInfo.jsx (caller),
 *           ui/DisclosureRow.jsx (a plain closed row on <details>),
 *           EditAccordionCard.jsx (the owner's edit cards: closed on every
 *           width, with a preview), GuideDetails.jsx (a native <details>).
 * History:  MEH-4467 (creation, Sapir 23/12: the shorter business page)
 */
import { useId } from "react";
import { CaretDown } from "@phosphor-icons/react";
import Pressable from "@/components/ui/Pressable";

// The details end on a «show more», however deep it sits: its 44px tap area
// already holds the gap, so the panel adds almost none.
const ENDS_ON_TOGGLE =
  "has-[>:last-child>[data-show-more]:last-child,>:last-child>:last-child>[data-show-more]:last-child,>:last-child>:last-child>:last-child>[data-show-more]:last-child,>:last-child>:last-child>:last-child>:last-child>[data-show-more]:last-child]:pb-1";

/**
 * `closedSummary` takes the summary's place while the details are hidden: it
 * also says what the details themselves say, so the two never stand together.
 * With no `children` the row says everything in its summary and has no toggle.
 * @param {{
 *   id?: string,
 *   icon: import("react").ElementType,
 *   title: string,
 *   summary?: import("react").ReactNode,
 *   closedSummary?: import("react").ReactNode,
 *   open?: boolean,
 *   onToggle?: () => void,
 *   action?: import("react").ReactNode,
 *   className?: string,
 *   children?: import("react").ReactNode,
 *   "data-testid"?: string,
 * }} props
 */
export default function InfoDisclosureRow({ id, icon: Icon, title, summary = null, closedSummary = null, open = false, onToggle, action = null, className = "", children = null, "data-testid": testid }) {
  const uid = useId();
  const titleId = `${uid}-title`;
  const summaryId = `${uid}-summary`;
  const panelId = `${uid}-panel`;
  const expandable = children !== null;
  const split = expandable && closedSummary !== null;
  // Hidden words still count in a name built by aria-labelledby.
  const lineId = split && !open ? `${summaryId}-closed` : summary ? summaryId : null;
  const LINE = "mt-0.5 max-w-read text-sm leading-snug text-fg-muted";
  return (
    <div id={id} className={className} data-testid={testid} data-open={expandable ? open : undefined}>
      <div className="[container:info-row/inline-size] relative flex min-h-16 items-center gap-3 py-3">
        {/* Decorative: gives its room to the words when the text is enlarged. */}
        <Icon size={20} className="shrink-0 text-primary [@container_info-row_(max-width:12rem)]:hidden" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="text-base font-bold leading-snug text-text">{title}</h3>
          {split && !open && <p id={`${summaryId}-closed`} className={`${LINE} lg:hidden`}>{closedSummary}</p>}
          {summary && <p id={summaryId} className={`${LINE} ${split && !open ? "hidden lg:block" : ""}`}>{summary}</p>}
        </div>
        {expandable && (
          <>
            <CaretDown
              size={18}
              weight="bold"
              aria-hidden="true"
              className={`shrink-0 text-primary transition-transform motion-reduce:transition-none lg:hidden ${open ? "rotate-180" : ""}`}
            />
            {/* The whole row is the target; the title and the line stay plain
                text for readers and search. */}
            <Pressable
              onClick={onToggle}
              aria-expanded={open}
              aria-controls={panelId}
              aria-labelledby={lineId ? `${titleId} ${lineId}` : titleId}
              data-testid={testid ? `${testid}-toggle` : undefined}
              className="absolute -inset-x-2 inset-y-0 rounded-lg hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary lg:hidden"
            />
          </>
        )}
        {/* Above the overlay, so the owner's pencil keeps its own tap; an
            action that draws nothing takes no gap from the arrow. */}
        {action && <div className="relative z-10 shrink-0 empty:hidden">{action}</div>}
      </div>
      {expandable && (
        // ps-8: the details and their lines start under the title, not the
        // icon, so an inner line never reads as the next row's line.
        <div id={panelId} className={`ps-8 pb-5 pt-1 ${ENDS_ON_TOGGLE} lg:block ${open ? "" : "hidden"}`}>
          {children}
        </div>
      )}
    </div>
  );
}
