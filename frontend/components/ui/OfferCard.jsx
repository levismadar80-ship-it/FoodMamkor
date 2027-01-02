// @ts-check
"use client";

import { CARD_SURFACE, CARD_SURFACE_HOVER } from "./cardSurface";
import { Link } from "@/i18n/navigation";
import StruckPrice from "@/components/ui/StruckPrice";

/**
 * Module:   OfferCard
 * Purpose:  The one card for a time-limited offer on a business page — a group
 *           buy and a surprise bag — so the two read as one family: optional
 *           icon tile, title + «where» lines, big price with the struck regular
 *           price, gold saving line, beige status band, then any actions.
 * Does NOT: fetch, format prices or decide what to say — callers pass ready
 *           text. Does not set its width: the parent grid does (both offer
 *           sections use `grid gap-3 sm:grid-cols-2`, so the cards match).
 * Related:  app/[locale]/producer/[id]/components/ProducerActivities.jsx
 *           (GroupBuyRow) · components/rescue/RescueSection.jsx (bag card)
 * History:  MEH-3585 (Sapir 21/11: «עיצוב אחיד» — the bag card was a second
 *           hand-written copy and drifted: double width, a bare «נשארו 4»)
 */

/**
 * @param {object} props
 * @param {string} [props.href]          the whole card is this link (no buttons inside then)
 * @param {string} props.testId
 * @param {import("react").ReactNode} [props.icon]      a tile before the title
 * @param {import("react").ReactNode} [props.title]     h3 text; omitted → no h3
 * @param {string} [props.titleTestId]
 * @param {import("react").ReactNode} [props.trailing]  beside the title (e.g. a caret)
 * @param {import("react").ReactNode} [props.lines]     under the title (product, where)
 * @param {import("react").ReactNode} [props.price]     the price the buyer pays
 * @param {string} [props.priceTestId]
 * @param {import("react").ReactNode} [props.worth]     struck-through regular price
 * @param {import("react").ReactNode} [props.worthNote] in words instead, when it is an estimate and never was a price (MEH-4467)
 * @param {string} [props.worthTestId]
 * @param {import("react").ReactNode} [props.unit]      unit text after the price
 * @param {import("react").ReactNode} [props.saving]    the gold line; falsy → none
 * @param {string} [props.savingTestId]
 * @param {import("react").ReactNode} [props.bandStart] beige band, start side (status)
 * @param {import("react").ReactNode} [props.bandEnd]   beige band, end side (time)
 * @param {import("react").ReactNode} [props.children]  actions under the band
 */
export default function OfferCard(props) {
  const { href, testId, children } = props;
  const cls = `${CARD_SURFACE} flex flex-col gap-3 p-4`;
  // Two shared rows (globals.css «Align within each row only»): what it is, then
  // price, band and actions, so two offers side by side keep one price height.
  const body = (
    <>
      <OfferHead {...props} />
      <div className="flex flex-col gap-3 empty:hidden">
        <OfferPrice {...props} />
        <OfferBand {...props} />
        {children}
      </div>
    </>
  );
  return href ? (
    <Link href={href} data-testid={testId} data-row-card="2" className={`${cls} ${CARD_SURFACE_HOVER} focus-ring`}>
      {body}
    </Link>
  ) : (
    <div data-testid={testId} data-row-card="2" className={cls}>
      {body}
    </div>
  );
}

/** @param {any} props */
function OfferHead({ icon, title, titleTestId, trailing, lines }) {
  return (
    <div className="flex items-start gap-3">
      {icon && (
        <span aria-hidden="true" className="size-touch rounded-lg bg-green-50 text-primary grid place-items-center shrink-0">
          {icon}
        </span>
      )}
      <div className="min-w-0 flex-1">
        {title && (
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-headline-md text-lg font-bold text-text leading-snug line-clamp-2 min-w-0" data-testid={titleTestId}>
              {title}
            </h3>
            {trailing}
          </div>
        )}
        {lines}
      </div>
      {/* No title: beside the lines. In a row of its own it stood on the start side, over them. */}
      {!title && trailing}
    </div>
  );
}

/** @param {any} props */
function OfferPrice({ price, priceTestId, worth, worthNote, worthTestId, unit, saving, savingTestId }) {
  if (price === null || price === undefined) return null;
  return (
    <div>
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="font-headline-md text-2xl font-bold text-text leading-none numeric" data-testid={priceTestId}>
          {price}
        </span>
        {worth !== null && worth !== undefined && (
          // Decorative (aria-hidden): read aloud as a second bare price it says nothing useful.
          <StruckPrice className="text-sm numeric" testId={worthTestId}>
            {worth}
          </StruckPrice>
        )}
        {worthNote && (
          <span className="text-sm text-fg-muted" data-testid={worthTestId}>
            {worthNote}
          </span>
        )}
        {unit && <span className="text-xs text-fg-muted">{unit}</span>}
      </p>
      {saving ? (
        <p className="mt-1 text-xs font-semibold text-gold-deep" data-testid={savingTestId}>
          {saving}
        </p>
      ) : null}
    </div>
  );
}

/** @param {any} props */
function OfferBand({ bandStart, bandEnd }) {
  if (!bandStart && !bandEnd) return null;
  // flex-wrap: ten seeds + a long count can exceed a 375 card; the end side
  // then drops under the start side instead of overflowing.
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg bg-background-alt px-2.5 py-2">
      {bandStart && <span className="flex flex-wrap items-center gap-2 min-w-0">{bandStart}</span>}
      {bandEnd && <span className="flex items-center gap-1 text-xs text-fg-muted max-w-full shrink-0">{bandEnd}</span>}
    </div>
  );
}
