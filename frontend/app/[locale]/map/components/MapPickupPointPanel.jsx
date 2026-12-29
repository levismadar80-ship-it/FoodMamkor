// @ts-check
"use client";

/**
 * Module:   MapPickupPointPanel
 * Purpose:  The action panel under the picked-business card on the phone map,
 *           for EVERY pin (one card for all pins, Sapir 25/11 — Google Maps /
 *           Apple Maps give every place the same card with directions):
 *           Waze / Google Maps to the point when it is exact, in ONE row of
 *           round icons with the contact button and the heart (Sapir 20/12).
 *           No «לדף בית העסק» button (Sapir 21/12): the card above already
 *           opens the page (its chevron, or a tap on the picked card). When the tapped pin is a pickup point or a market
 *           stand it also says when and how to collect there (its hours, pickup
 *           days, next pickup, «הוראות איסוף») — MEH-3756.
 * Does NOT: render the business card (MapProducerCard.jsx, central, untouched)
 *           or decide when it is shown (MobileSheetSelectedCard.jsx). Does not
 *           compute the days or the next date (components/PickupSchedule.jsx),
 *           or build a nav URL (lib/nav-links.js). The main-channel contact
 *           button comes in as `lead` and the heart as `actions` (MapPickedCardActions
 *           in MapPickedCardExtras.jsx, MEH-4622).
 * States:   no tapped location (picked from the list) → the business's first
 *           non-secondary point, else its first point; no usable point → only
 *           the actions. An approximate point → no nav links (its pin is not
 *           where she goes) and no note (the API withholds it, MEH-3593). A
 *           pickup point with nothing set → only the nav links and the actions.
 *           Nothing to show at all → no panel.
 * Related:  components/DeliveryBlock.jsx PickupRow (the same point on the
 *           business page), components/NavAppGlyphs.jsx AddressNavLinks.
 * History:  MEH-3756 (creation, pickup points only); every pin (Sapir 25/11);
 *           one row (Sapir 20/12); page button removed (Sapir 21/12).
 */

import { useTranslations } from "next-intl";

import { GoogleMapsGlyph, WazeGlyph } from "@/components/NavAppGlyphs";
import ExternalLink from "@/components/ui/ExternalLink";
import { ACTION_TILE, ACTION_TILE_FACE, ACTION_TILE_LABEL } from "@/components/ui/overlay-icon-button";
import Divided from "@/components/ui/Divided";
import PickupSchedule from "@/components/PickupSchedule";
import PickupGroupLink from "@/components/PickupGroupLink"; // MEH-4195
import { pickupNoteText } from "@/lib/pickup-note-link";
import { coordsNavLinks } from "@/lib/nav-links";
import { producerPoints } from "@/lib/producer-points";
import { hebrewLang } from "@/lib/hebrew-lang";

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
 * True when a point is a real address she can drive to, not a home shown only
 * roughly. `precision` missing = an old row, which the API serialises as exact.
 * @param {any} point
 */
export function isExactPoint(point) {
  return Boolean(point) && (point.precision ?? "exact") === "exact";
}

/**
 * @param {{ producer: any, location: any, lead?: import("react").ReactNode, actions?: import("react").ReactNode }} props
 * `lead`: the business's main-channel contact button, first in the row (Sapir 21/12: most
 * businesses work by order or delivery, so contact comes before the way there).
 * `actions`: the route tile (MEH-4784) and the heart, last in the row, after the nav icons.
 */
export default function MapPickupPointPanel({ producer, location, lead = null, actions = null }) {
  const tMini = useTranslations("map.mini");
  const point = panelPoint(producer, location);
  // Pickup details only for a pickup pin she actually tapped.
  const pickup = isPickupPoint(location);
  const navLinks = isExactPoint(point) ? coordsNavLinks(point.lat, point.lng) : null;
  const hours = pickup ? location.opening_hours || "" : "";
  // MEH-4195: the invite shows as its own link, not inside the note's text.
  const note = pickup ? pickupNoteText(location.pickup_note, location.pickup_group_url) : "";
  if (!pickup && !navLinks && !lead && !actions) return null;
  return (
    <Divided data-testid="map-pickup-panel">
      {pickup && (
        <div className="px-4 pb-2 space-y-1">
          <PickupSchedule loc={location} producer={producer} hours={hours || null} hoursText={hours} />
          {note && (
            <p className="text-xs text-fg-muted" data-testid="map-pickup-note" lang={hebrewLang(note)}>{note}</p>
          )}
          <PickupGroupLink href={location.pickup_group_url} producerId={producer?.id} />
        </div>
      )}
      {/* Sapir 20/12 («יותר מידי כפתורים»): ONE row of actions, Google Maps
          place-card style: contact, Waze, Google Maps and the heart
          as same-size round icons. Sapir 21/12 («למה צריך את הכפתור של לדף
          בית העסק»): no page button, the card above already opens the page
          (its chevron, MEH-1243). Sapir 21/12 («תחקור איך זה נראה באתרים
          אחרים»): a short word under each icon in equal columns, as Google
          Maps, Apple Maps and Airbnb do; the nav span is `contents` so its
          two links share the row with the rest. The link's name is its word;
          the longer «פתיחה ב-Waze» stays as the tooltip. */}
      {(navLinks || lead || actions) && (
      <div className="flex items-start gap-1 px-2 pb-3" data-testid="map-picked-actions">
        {lead}
        {navLinks && (
          <span className="contents" data-testid="map-pickup-nav">
            <ExternalLink href={navLinks.waze} newTab title={tMini("open_in_waze_aria")} className={ACTION_TILE}>
              <span className={ACTION_TILE_FACE}><WazeGlyph /></span>
              <span className={ACTION_TILE_LABEL}>{tMini("open_in_waze")}</span>
            </ExternalLink>
            <ExternalLink href={navLinks.google} newTab title={tMini("open_in_google_aria")} className={ACTION_TILE}>
              <span className={ACTION_TILE_FACE}><GoogleMapsGlyph /></span>
              <span className={ACTION_TILE_LABEL}>{tMini("open_in_google")}</span>
            </ExternalLink>
          </span>
        )}
        {actions}
      </div>
      )}
    </Divided>
  );
}
