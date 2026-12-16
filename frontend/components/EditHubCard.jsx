// @ts-check
"use client";

/**
 * Module:   EditHubCard
 * Purpose:  Hub-view group tile for the producer edit tab (MEH-1408). The edit
 *           tab moved from one flat accordion list to hub-and-spoke: a hub of 4
 *           group tiles, each entering a group that shows only its accordion
 *           cards. This is the presentational tile — title + aggregated status
 *           + a peek of the group's existing MEH-1158 previews + the MEH-1132
 *           next-step marker.
 * Does NOT: own navigation, URL state, or any card logic — the page
 *           (producer/dashboard/edit/page.js) passes onClick (router.push into
 *           the group) and composes every prop. A styled <button>, or a <Link> when `href` is given (MEH-3723).
 * Related:  components/EditAccordionCard.jsx (the spoke card + PreviewThumbs/
 *           Chips primitives reused here); app/[locale]/producer/dashboard/
 *           edit/page.js (GROUPS config, group state, previews map).
 * History:  MEH-1408 (creation — edit-tab hub-and-spoke, shell-only).
 *           MEH-4467 (a row in one list card; the page draws the card).
 *           MEH-3723 (optional `href`: a tile that opens its own page).
 *
 * RTL: logical properties only; the drill-in caret uses CaretRight +
 * rtl:rotate-180 (the MEH-1355/MEH-938 forward-indicator convention) so it
 * points inline-forward in both directions.
 */

import { CaretRight } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import Pressable from "@/components/ui/Pressable";

/**
 * @param {{ title: string, marker?: import("react").ReactNode, statusLine?: string,
 *   previews?: import("react").ReactNode[], onClick?: () => void, href?: string, testId?: string }} props
 */
export default function EditHubCard({
  title,
  // MEH-1132 next-step gold dot, rendered beside the title when the group holds
  // the next step. Additive + default-off (same contract as EditAccordionCard).
  marker,
  // Aggregated one-line status ("{done} of {total} completed"), muted.
  statusLine,
  // Up to a few of the group's existing preview nodes (thumbs / chips / glyphs)
  // — MEH-1158 primitives, composed by the page from the fetched profile.
  previews = [],
  onClick,
  // MEH-3723: a tile that opens a page of its own (the Google profile tool)
  // passes href instead of onClick and renders as a link.
  href,
  testId,
}) {
  const className = "w-full min-h-touch flex items-center justify-between gap-3 px-4 py-3.5 text-start hover:bg-primary/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary transition-colors";
  const content = (
    <>
      <span className="min-w-0">
        <span className="block text-base font-bold text-text">
          {title}
          {marker}
        </span>
        {statusLine && (
          <span className="block mt-0.5 text-xs font-normal text-fg-muted truncate">
            {statusLine}
          </span>
        )}
        {previews.length > 0 && (
          <span className="flex items-center gap-2 mt-2 overflow-hidden">
            {/* MEH-2605: the FIRST preview keeps its width and the rest give
                way. With every slot min-w-0 the thumbnail row (fixed-size items)
                shrank below its content and its "+N" chip painted over the
                category chips beside it at 375px. The later slots clip, so a
                long chip truncates to "…" instead of being covered.
                Contract: slot 0 must be a short, fixed-shape preview — the
                caller's HUB_PREVIEW_KEYS allowlist (edit/page.js) guarantees it. */}
            {previews.map((node, i) => (
              <span key={i} className={i === 0 ? "shrink-0" : "min-w-0 overflow-hidden"}>
                {node}
              </span>
            ))}
          </span>
        )}
      </span>
      <CaretRight
        size={18}
        aria-hidden="true"
        className="shrink-0 text-fg-muted rtl:rotate-180"
      />
    </>
  );
  return href ? (
    <Link href={href} data-testid={testId} className={className}>
      {content}
    </Link>
  ) : (
    <Pressable type="button" onClick={onClick} data-testid={testId} className={className}>
      {content}
    </Pressable>
  );
}
