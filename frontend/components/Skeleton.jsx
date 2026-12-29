// @ts-check
"use client";

import { CARD_SURFACE } from "@/components/ui/cardSurface";
import Card from "@/components/ui/Card";
import { useTranslations } from "next-intl";
import { useSlowLoading } from "@/lib/slow-loading"; // MEH-4316
import SlowLoadingWatch from "@/components/ui/SlowLoadingWatch";
import { rowListLook } from "@/components/ui/row-list-look";

/**
 * Loading placeholders: the shape of what is coming, in its own size, so
 * nothing moves when the content lands.
 *
 * One look for all of them (MEH-3068, Sapir 23/12): the `.skeleton-*` rules in
 * app/globals.css hold the one grey, the one 1.8 s pulse (MEH-991) and the
 * 300 ms wait before anything shows, so a fast load shows no placeholder.
 *   skeleton-box     a bar: grey + pulse + the wait
 *   skeleton-pulse   the pulse alone, for a block with a fill of its own
 *   skeleton-reveal  the wait alone, for a card frame around bars
 *   loader-instant   on a wrapper: no wait, because this placeholder replaces
 *                    one that is already on the screen (a second wait would
 *                    show as a blink)
 */

const SKELETON_TONES = {
  neutral: "skeleton-box",
  brand: "skeleton-pulse bg-green-50",
  page: "skeleton-pulse bg-background",
};

/**
 * MEH-3068: SkeletonBlock — the one loading bar / box outside the shaped
 * skeletons below. Callers pass only SHAPE (size, radius, margin) in
 * `className`; the look comes from `tone`. Display (block, inline-block, flex)
 * stays the caller's.
 * Guard: __tests__/LoadingGuard.test.js.
 *   tone="neutral" (default) — every text / card bar
 *   tone="brand"   bg-green-50 — map placeholders and image slots on green UI
 *   tone="page"    bg-background — the /map pane placeholder
 * `watch` — on one block of a screen that waits: after 6 seconds in view the
 * site says it is still loading (MEH-4316; guard: LoadingGuard).
 *
 * @param {{ as?: import("react").ElementType, tone?: "neutral"|"brand"|"page", watch?: boolean, className?: string, children?: import("react").ReactNode, [key: string]: unknown }} props
 */
export function SkeletonBlock({ as: Tag = "span", tone = "neutral", watch = false, className = "", children, ...rest }) {
  return (
    <Tag className={`${SKELETON_TONES[tone]} ${className}`} {...rest}>
      {children}
      {watch && <SlowLoadingWatch />}
    </Tag>
  );
}

/**
 * ProducerCard-shaped skeleton. Matches the flat white card (Sapir 15/12)
 * so we don't regress CLS: the card's tall photo, body of name +
 * description + place + two lines of details, no icon grid.
 */
export function SkeletonProducerCard() {
  return (
    <div
      className={`${CARD_SURFACE} skeleton-reveal flex flex-col`}
      data-producer-card-skeleton=""
      aria-hidden="true"
    >
      <div data-card-skeleton-photo="" className="bg-background w-full aspect-[25/27] sm:aspect-square" />
      {/* The card's own slots (globals.css «Six text lines»), so it arrives at the same height. */}
      <div className="px-2.5 py-3 sm:p-4 flex-1 flex flex-col gap-1.5">
        <div className="flex flex-col gap-1">
          <div className="flex flex-col gap-2" data-card-words="">
            <div className="skeleton-box rounded-lg h-5 w-[80%]" />
            <div className="skeleton-box rounded-lg h-3.5 w-[90%]" />
            <div className="skeleton-box rounded-lg h-3.5 w-[65%]" />
          </div>
          <div className="flex h-[1lh] items-center text-xs leading-snug">
            <div className="skeleton-box rounded-lg h-3 w-[55%]" />
          </div>
        </div>
        <div className="flex flex-col gap-2 border-t border-transparent pt-1.5" data-card-details="">
          <div className="skeleton-box rounded-lg h-3 w-[70%]" />
          <div className="skeleton-box rounded-lg h-3 w-[45%]" />
        </div>
      </div>
    </div>
  );
}

/**
 * Grid of skeleton cards — matches the producer grid layout.
 *
 * @param {{ count?: number, slot?: import("react").ReactNode, slotAfter?: number, followsView?: boolean }} props
 *   slot — a full-width block drawn after the first `slotAfter` cards, where
 *   the real grid draws it (home's «עכשיו בעונה» row), so it does not
 *   move when the cards arrive.
 *   followsView — the list it stands for is a BusinessCardGrid, so a phone
 *   draws it two in a row or one, as the visitor chose.
 */
export function SkeletonProducerGrid({ count = 8, slot = null, slotAfter = 4, followsView = false }) {
  const t = useTranslations("common.skeleton");
  const ref = useSlowLoading();
  const cards = Array.from({ length: count }).map((_, i) => <SkeletonProducerCard key={i} />);
  return (
    <div
      ref={ref}
      className="grid grid-cols-2 gap-3 md:gap-6 lg:grid-cols-4"
      data-card-grid={followsView ? "" : undefined}
      role="status"
      aria-label={t("loading_businesses")}
    >
      {slot ? (
        <>
          {cards.slice(0, slotAfter)}
          <div className="col-span-full my-4 min-w-0">{slot}</div>
          {cards.slice(slotAfter)}
        </>
      ) : (
        cards
      )}
    </div>
  );
}

/* ── MEH-2601 — shape skeletons for dashboard + admin wait states ──────────
   Where the coming content's SHAPE is known (a list, a table, a form, stat
   tiles) draw it, instead of the bare «בטעינה…» line those screens showed.
   Unknown shape → components/BrandLoader.jsx (MEH-2599), never these.
   Each one carries role="status" and keeps the screen's existing loading copy
   sr-only, so specs that wait for that copy to leave the DOM keep working and
   no new copy enters the UI. */

/** @param {{ label?: string, className?: string, testId?: string, children?: import("react").ReactNode }} props */
function SkeletonStatus({ label, className = "", testId, children }) {
  const ref = useSlowLoading();
  return (
    <div ref={ref} className={`skeleton-reveal ${className}`} role="status" aria-busy="true" data-testid={testId}>
      {label ? <span className="sr-only">{label}</span> : null}
      {children}
    </div>
  );
}

/**
 * MEH-3871: the business page's review rows while page 1 loads, in the real
 * row's box (ReviewsSection: py-6 · 40px initial · name 22px + 4px + stars
 * 14px · 12px · one 26px body line = 126px). The generic list rows were 70px,
 * so three of them grew by ~170px when the reviews arrived and pushed the
 * delivery section down under a reader who had already scrolled to it.
 *
 * @param {{ count?: number, label?: string, testId?: string }} props
 */
export function SkeletonReviewRows({ count = 3, label, testId }) {
  return (
    <SkeletonStatus label={label} className={rowListLook()} testId={testId}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="py-6" aria-hidden="true">
          <div className="flex items-start gap-3 mb-3">
            <div className="skeleton-box w-10 h-10 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1">
              <div className="h-[22px] flex items-center"><div className="skeleton-box rounded-lg h-[14px] w-[45%]" /></div>
              <div className="mt-1 skeleton-box rounded-lg h-[14px] w-[84px]" />
            </div>
          </div>
          <div className="h-[26px] flex items-center"><div className="skeleton-box rounded-lg h-[14px] w-[85%]" /></div>
        </div>
      ))}
    </SkeletonStatus>
  );
}

/** Rows of thumbnail + title + meta line — recipe / event / follower lists. */
/** @param {{ count?: number, label?: string, className?: string, testId?: string }} props */
export function SkeletonList({ count = 4, label, className = "", testId }) {
  return (
    <SkeletonStatus label={label} className={`space-y-3 ${className}`} testId={testId}>
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-3 bg-surface-card border border-border rounded-md p-3"
          aria-hidden="true"
        >
          <div className="skeleton-box rounded-sm w-11 h-11 shrink-0" />
          <div className="flex-1 min-w-0 flex flex-col gap-2">
            <div className="skeleton-box rounded-lg h-[14px] w-[62%]" />
            <div className="skeleton-box rounded-lg h-[10px] w-[38%]" />
          </div>
        </div>
      ))}
    </SkeletonStatus>
  );
}

/**
 * Plain rows of one or more text lines — the lists that are not cards: posts,
 * an order's history, search suggestions, a checklist. The defaults are the
 * dashboard's divided list (`divide-y`, `py-3`); a list whose rows have a frame
 * or a tighter padding passes its own row classes.
 *
 * @param {{ count?: number, lines?: number, thumb?: string, rowClassName?: string, label?: string, className?: string, testId?: string }} props
 *   thumb — size and radius of the picture at the start of a row, e.g.
 *   "w-12 h-12 rounded-md"; none by default.
 */
export function SkeletonRows({
  count = 3,
  lines = 1,
  thumb,
  rowClassName = "py-3",
  label,
  className = "divide-y divide-border",
  testId,
}) {
  const widths = ["62%", "38%", "50%"];
  return (
    <SkeletonStatus label={label} className={className} testId={testId}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className={`flex items-center gap-3 ${rowClassName}`} aria-hidden="true">
          {thumb && <div className={`skeleton-box shrink-0 ${thumb}`} />}
          {/* Each bar sits in the 20px line of `text-sm`, so a row is as tall
              as the text that replaces it. */}
          <div className="flex-1 min-w-0">
            {Array.from({ length: lines }).map((_, l) => (
              <div key={l} className="h-5 flex items-center">
                <div
                  className={`skeleton-box rounded-lg ${l === 0 ? "h-[14px]" : "h-[10px]"}`}
                  style={{ width: widths[(i + l) % widths.length] }}
                />
              </div>
            ))}
          </div>
        </div>
      ))}
    </SkeletonStatus>
  );
}

/** A heading and cards of rows: what a dashboard page looks like before its data. */
export function SkeletonDashboardShape() {
  return (
    <div className="max-w-5xl mx-auto px-4 py-10" aria-hidden="true">
      <SkeletonBlock as="div" className="h-8 w-40 rounded-md mb-6" />
      <div className="space-y-6">
        {[0, 1].map((card) => (
          <div key={card} className={`skeleton-reveal bg-surface border border-border rounded-lg ${rowListLook()}`}>
            {["w-1/2", "w-1/3", "w-2/5"].map((bar) => (
              <div key={bar} className="p-4 space-y-2.5">
                <SkeletonBlock as="div" className={`h-[14px] rounded-lg ${bar}`} />
                <SkeletonBlock as="div" className="h-[10px] w-3/4 rounded-lg" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * A dashboard page while its data loads: the same shape the layout draws while
 * sign-in resolves, so the two read as one placeholder.
 *
 * @param {{ label?: string, className?: string, testId?: string }} props
 */
export function SkeletonDashboardPage({ label, className = "", testId }) {
  return (
    <SkeletonStatus label={label} className={className} testId={testId}>
      <SkeletonDashboardShape />
    </SkeletonStatus>
  );
}

/**
 * Admin data table. md and up: a header line + `rows` lines of `cols` cells.
 * Below md: one card per row, three label/value lines — the same shape the
 * `.table-stack` tables (MEH-2426) collapse to, so nothing scrolls sideways.
 * `rowsOnly`: inside a real table, which already draws the frame and the header.
 *
 * @param {{ rows?: number, cols?: number, rowsOnly?: boolean, label?: string, className?: string, testId?: string }} props
 */
export function SkeletonTable({ rows = 5, cols = 4, rowsOnly = false, label, className = "", testId }) {
  const widths = ["70%", "45%", "55%", "35%", "60%", "40%", "50%"];
  return (
    <SkeletonStatus label={label} className={className} testId={testId}>
      <div
        className={`hidden md:block ${rowsOnly ? rowListLook() : "rounded-md border border-border overflow-hidden bg-surface-card"}`}
        aria-hidden="true"
        data-testid="skeleton-table-wide"
      >
        {!rowsOnly && (
          <div
            className="grid gap-4 px-4 py-3 bg-background-alt/60"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }).map((_, c) => (
              <div key={c} className="skeleton-box rounded-lg h-[10px] w-[50%]" />
            ))}
          </div>
        )}
        {Array.from({ length: rows }).map((_, r) => (
          <div
            key={r}
            className={`grid gap-4 px-4 py-4 ${rowsOnly ? "" : "border-t border-border"}`}
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }).map((_, c) => (
              <div
                key={c}
                className="skeleton-box rounded-lg h-[14px]"
                style={{ width: widths[(r + c) % widths.length] }}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="md:hidden space-y-3" aria-hidden="true" data-testid="skeleton-table-stack">
        {Array.from({ length: Math.min(rows, 4) }).map((_, r) => (
          <div key={r} className="bg-surface-card border border-border rounded-md px-4 py-3 space-y-2">
            {[0, 1, 2].map((l) => (
              <div key={l} className="flex items-center gap-3">
                <div className="skeleton-box rounded-lg h-[10px] w-16 shrink-0" />
                <div className="skeleton-box rounded-lg h-[12px]" style={{ width: widths[(r + l) % widths.length] }} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </SkeletonStatus>
  );
}

/** Label + field pairs — the edit pages, settings, the dashboard edit cards. *
 * @param {{ fields?: number, label?: string, className?: string, testId?: string }} props
 */
export function SkeletonForm({ fields = 5, label, className = "", testId }) {
  return (
    <SkeletonStatus label={label} className={`space-y-5 ${className}`} testId={testId}>
      {Array.from({ length: fields }).map((_, i) => (
        <div key={i} className="space-y-2" aria-hidden="true">
          <div className="skeleton-box rounded-lg h-[12px] w-28" />
          <div className={`skeleton-box rounded-md w-full ${i === fields - 1 ? "h-24" : "h-11"}`} />
        </div>
      ))}
    </SkeletonStatus>
  );
}

/** A row of stat tiles — the admin home and analytics. *
 * @param {{ count?: number, label?: string, className?: string, testId?: string }} props
 */
export function SkeletonTiles({ count = 4, label, className = "", testId }) {
  return (
    <SkeletonStatus
      label={label}
      className={`grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4 ${className}`}
      testId={testId}
    >
      {Array.from({ length: count }).map((_, i) => (
        <Card key={i} className="space-y-3" aria-hidden="true">
          <div className="skeleton-box rounded-lg h-[10px] w-[55%]" />
          <div className="skeleton-box rounded-lg h-[28px] w-[40%]" />
        </Card>
      ))}
    </SkeletonStatus>
  );
}

/**
 * MEH-2606 — a detail page (group buy, experience): optional hero band, then
 * tag + title + meta row + content block, the geometry EventDetailClient's
 * MEH-858 skeleton draws, so the page does not jump on hydrate. `width` is the
 * loaded page's own container class (group buy max-w-7xl, experience
 * max-w-7xl) so the placeholder column matches the content column.
 *
 * @param {{ hero?: boolean, width?: string, label?: string, className?: string, testId?: string }} props
 */
export function SkeletonDetail({ hero = true, width = "max-w-3xl", label, className = "", testId }) {
  return (
    <SkeletonStatus label={label} className={className} testId={testId}>
      {/* Hero geometry = the experience cover with an image (ExperienceDetailClient,
          MEH-2559): inside the page column, 210/300/380 px, rounded on lg. */}
      {hero && (
        <div className={`${width} mx-auto lg:px-4 lg:pt-6`} aria-hidden="true">
          <div className="skeleton-box h-[210px] md:h-[300px] lg:h-[380px] lg:rounded-xl" data-skeleton="hero" />
        </div>
      )}
      <div className={`${width} mx-auto px-4 py-12`} aria-hidden="true" data-skeleton="column">
        <div className="skeleton-box rounded-full w-24 h-6 mb-3" />
        <div className="skeleton-box rounded-lg w-3/4 h-10 mb-4" />
        <div className="flex flex-wrap gap-4 mb-6">
          <div className="skeleton-box rounded-lg w-40 h-4" />
          <div className="skeleton-box rounded-lg w-28 h-4" />
          <div className="skeleton-box rounded-lg w-20 h-4" />
        </div>
        <div className="skeleton-box rounded-lg w-full h-32" />
      </div>
    </SkeletonStatus>
  );
}

/**
 * MEH-858 F7 → MEH-3983: the event page's wait state, moved here from
 * EventDetailClient so the client fallback and the route's loading.js draw the
 * same frame (a second copy would drift). Full-width 360px cover, then the
 * max-w-7xl column: category pill, title, three meta lines, body block.
 *
 * @param {{ label?: string, testId?: string }} props
 */
export function SkeletonEventDetail({ label, testId }) {
  return (
    // MEH-1957: aria-label needs a role to be permitted (axe aria-prohibited-attr).
    <div role="status" aria-busy="true" aria-label={label} data-testid={testId}>
      <SkeletonBlock as="div" watch className="h-[360px]" />
      <div className="max-w-7xl mx-auto px-4 py-12">
        <SkeletonBlock className="block w-24 h-6 rounded-full mb-3" />
        <SkeletonBlock className="block w-3/4 max-w-xl h-10 rounded mb-4" />
        <div className="flex flex-wrap gap-4 mb-6">
          <SkeletonBlock className="w-40 h-4 rounded" />
          <SkeletonBlock className="w-28 h-4 rounded" />
          <SkeletonBlock className="w-20 h-4 rounded" />
        </div>
        <SkeletonBlock className="block w-full max-w-2xl h-32 rounded-lg" />
      </div>
    </div>
  );
}
