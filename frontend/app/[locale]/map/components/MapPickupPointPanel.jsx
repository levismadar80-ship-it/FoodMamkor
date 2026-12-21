// @ts-check
"use client";

/**
 * Module:   MapPickupPointPanel
 * Purpose:  The action panel under the picked-business card on the phone map,
 *           for EVERY pin (one card for all pins, Sapir 25/11 — Google Maps /
 *           Apple Maps give every place the same card with directions):
 *           Waze / Google Maps to the point when it is exact, and a «לדף
 *           בית העסק» button, all in ONE row (Sapir 20/12). When the tapped pin is a pickup point or a market
 *           stand it also says when and how to collect there (its hours, pickup
 *           days, next pickup, «הוראות איסוף») — MEH-3756.
 * Does NOT: render the business card (MapProducerCard.jsx, central, untouched)
 *           or decide when it is shown (MobileSheetSelectedCard.jsx). Does not
 *           compute the days or the next date (components/PickupSchedule.jsx),
 *           or build a nav URL (lib/nav-links.js). The one WhatsApp / call
 *           button and the heart sit just above, in MapPickedCardExtras.jsx
 *           (MEH-4622).
 * States:   no tapped location (picked from the list) → the business's first
 *           non-secondary point, else its first point; no usable point → only
 *           the button. An approximate point → no nav links (its pin is not
 *           where she goes) and no note (the API withholds it, MEH-3593). A
 *           pickup point with nothing set → only the nav links and the button.
 * Related:  components/DeliveryBlock.jsx PickupRow (the same point on the
 *           business page), components/NavAppGlyphs.jsx AddressNavLinks.
 * History:  MEH-3756 (creation, pickup points only); every pin (Sapir 25/11).
 */

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { GoogleMapsGlyph, WazeGlyph } from "@/components/NavAppGlyphs";
import ExternalLink from "@/components/ui/ExternalLink";
import { ACTION_ICON_BUTTON } from "@/components/ui/overlay-icon-button";
import PickupSchedule from "@/components/PickupSchedule";
import PickupGroupLink from "@/components/PickupGroupLink"; // MEH-4195
import { pickupNoteText } from "@/lib/pickup-note-link";
import { MAP_REFERRER } from "@/lib/map-view-state";
import { coordsNavLinks } from "@/lib/nav-links";
import { producerPath } from "@/lib/producer-path";
import { producerPoints } from "@/lib/producer-points";

const SECONDARY_KINDS = new Set(["pickup", "market_stand"]);

/** True when the tapped location is a pickup point or a market stand. */
export function isPickupPoint(/** @type {any} */ location) {
  return Boolean(location && SECONDARY_KINDS.has(location.kind));
}

/**
 * The point the panel navigates to: the tapped one, else (a pick from the list)
 * the business's first non-secondary point, else its first point, else null.
 * @param {any} producer @param {any} location
 */
export function panelPoint(producer, location) {
  if (location) return location;
  return (
    producerPoints(producer, { includeSecondary: false })[0]?.location
    ?? producerPoints(producer)[0]?.location
    ?? null
  );
}

/**
 * @param {{ producer: any, location: any, actions?: import("react").ReactNode }} props
 * `actions`: the WhatsApp / call button and the heart (MapPickedCardActions),
 * placed in the same row as the nav icons.
 */
export default function MapPickupPointPanel({ producer, location, actions = null }) {
  const tr = useTranslations("map.producer_card");
  const tMini = useTranslations("map.mini");
  const point = panelPoint(producer, location);
  // Pickup details only for a pickup pin she actually tapped.
  const pickup = isPickupPoint(location);
  // `precision` missing = an old row, which the API serialises as exact.
  const exact = Boolean(point) && (point.precision ?? "exact") === "exact";
  const navLinks = exact ? coordsNavLinks(point.lat, point.lng) : null;
  const path = producerPath(producer);
  const hours = pickup ? location.opening_hours || "" : "";
  // MEH-4195: the invite shows as its own link, not inside the note's text.
  const note = pickup ? pickupNoteText(location.pickup_note, location.pickup_group_url) : "";
  if (!navLinks && !path && !actions) return null;
  return (
    <div className="border-t border-border pt-3" data-testid="map-pickup-panel">
      {pickup && (
        <div className="px-4 pb-2 space-y-1">
          <PickupSchedule loc={location} producer={producer} hours={hours || null} hoursText={hours} />
          {note && (
            <p className="text-xs text-fg-muted" data-testid="map-pickup-note">{note}</p>
          )}
          <PickupGroupLink href={location.pickup_group_url} producerId={producer?.id} />
        </div>
      )}
      {/* Sapir 20/12 («יותר מידי כפתורים»): ONE row of actions, Google Maps
          place-card style. «לדף בית העסק» takes the free width; Waze, Google
          Maps, WhatsApp / call and the heart are same-size round icons after
          it. Before: an extras row (contact + a floating photo-style heart),
          two wide nav pills, and the page button on a third row. */}
      <div className="flex items-center gap-1.5 px-3 pb-3" data-testid="map-picked-actions">
        {path && (
          <Link
            href={`${path}?from=${MAP_REFERRER}`}
            className="flex min-w-0 flex-1 items-center justify-center min-h-touch rounded-full bg-action-primary px-3 text-sm font-semibold text-white hover:bg-action-primary-hover transition-colors focus-ring"
            data-testid="map-pickup-business-link"
          >
            <span className="truncate">{tr("business_page")}</span>
          </Link>
        )}
        {navLinks && (
          <span className="flex shrink-0 gap-1.5" data-testid="map-pickup-nav">
            <ExternalLink href={navLinks.waze} newTab aria-label={tMini("open_in_waze_aria")} title={tMini("open_in_waze_aria")} className={ACTION_ICON_BUTTON}>
              <WazeGlyph />
            </ExternalLink>
            <ExternalLink href={navLinks.google} newTab aria-label={tMini("open_in_google_aria")} title={tMini("open_in_google_aria")} className={ACTION_ICON_BUTTON}>
              <GoogleMapsGlyph />
            </ExternalLink>
          </span>
        )}
        {actions}
      </div>
    </div>
  );
}
