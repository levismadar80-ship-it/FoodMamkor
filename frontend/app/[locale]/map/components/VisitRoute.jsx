// @ts-check
"use client";

/**
 * Module:   VisitRoute
 * Purpose:  A day of visits from the map (MEH-4784): pick up to 4 businesses,
 *           set their order, open one driving route in Google Maps.
 *           - VisitRouteTile: the add / remove action in the picked card's
 *             action row (MapPickedCardPanel.jsx, phone and computer).
 *           - VisitRoutePill: «המסלול שלי · N» over the map. Its list is
 *             VisitRouteDialog.jsx, downloaded when it is opened.
 * Does NOT: keep the list (lib/visit-route.js), build the link
 *           (lib/nav-links.js), or work out the shortest order. The order is
 *           the visitor's, because opening hours decide it as much as distance.
 * States:   a business with no exact point (a home shown roughly, no place at
 *           all) → no button. 0 stops → no pill (MapPane gates it). 1 / many →
 *           pill, dialog closed or open. Full → a tap on add says why,
 *           with a button that opens the route.
 *           Removing the last stop closes the dialog, and «ביטול» is in
 *           a toast; with stops left it is a line in the open list.
 *           A route read from storage: hours come with the refresh
 *           (state/useRouteRefresh.js); until then a stop has no hours line.
 * Related:  MapPickupPointPanel.jsx (panelPoint, isExactPoint),
 *           VisitRouteDialog.jsx (the open list).
 * History:  MEH-4784 (creation).
 */
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Path } from "@phosphor-icons/react";

import Pressable from "@/components/ui/Pressable";
import { WindowLoading, windowChunk } from "@/components/ui/window-chunk";
import { ACTION_TILE, ACTION_TILE_FACE, ACTION_TILE_LABEL, OVERLAY_ICON_SIZE } from "@/components/ui/overlay-icon-button";
import { trackEvent } from "@/lib/analytics";
import { coordsNavLinks } from "@/lib/nav-links";
import { pointNameParts } from "@/lib/pickup-point-name";
import { producerPath } from "@/lib/producer-path";
import { showToast } from "@/lib/toast";
import {
  addRouteStop,
  getRouteStops,
  removeRouteStop,
  useRouteStops,
} from "@/lib/visit-route";
import useRouteRefresh from "../state/useRouteRefresh";
import { isExactPoint, isPickupPoint, panelPoint } from "./MapPickupPointPanel";

const VisitRouteDialog = dynamic(windowChunk(() => import("./VisitRouteDialog"), "VisitRouteDialog"), { ssr: false, loading: WindowLoading });

/**
 * The stop a business gives, at the tapped point or its main one. Null when
 * there is no exact point to drive to.
 * @param {any} producer @param {any} location
 * @returns {import("@/lib/visit-route").RouteStop | null}
 */
export function routeStopFor(producer, location) {
  const point = panelPoint(producer, location);
  if (!isExactPoint(point) || !coordsNavLinks(point.lat, point.lng)) return null;
  const { name, city } = pointNameParts({ label: point.label, city: point.city || producer.city });
  return {
    // The API serves no location id, so the point itself names the stop: a
    // shop and its market stand are two stops.
    key: `${producer.id}:${Number(point.lat)},${Number(point.lng)}`,
    producerId: String(producer.id),
    main: !isPickupPoint(point) && point.is_primary !== false,
    name: producer.name || "",
    place: [name, city].filter(Boolean).join(" · "),
    lat: Number(point.lat),
    lng: Number(point.lng),
    path: producerPath(producer),
    live: { producer, location: point },
  };
}

/** Asks the pill to open the route: the button that says «full» sits in another card. */
const OPEN_ROUTE = "map-route:open";

/** @param {any} producer @param {any} location */
function useRouteToggle(producer, location) {
  const t = useTranslations("map.route");
  const stop = routeStopFor(producer, location);
  const added = useRouteStops().some((s) => s.key === stop?.key);
  const toggle = () => {
    if (!stop) return;
    if (added) {
      removeRouteStop(stop.key);
      return;
    }
    if (!addRouteStop(stop)) {
      showToast.info(t("full"), { action: { label: t("title"), onClick: () => window.dispatchEvent(new Event(OPEN_ROUTE)) } });
      return;
    }
    trackEvent("visit_route_add", { stops: getRouteStops().length });
  };
  return { t, available: Boolean(stop), added, toggle };
}

/** @param {{ producer: any, location?: any }} props */
export function VisitRouteTile({ producer, location = null }) {
  const { t, available, added, toggle } = useRouteToggle(producer, location);
  if (!available) return null;
  return (
    <Pressable onClick={toggle} aria-label={t(added ? "added" : "add")} data-testid="map-route-tile" className={ACTION_TILE}>
      <span className={added ? `${ACTION_TILE_FACE} ring-2 ring-primary` : ACTION_TILE_FACE}>
        <Path size={OVERLAY_ICON_SIZE} weight={added ? "fill" : "regular"} aria-hidden="true" />
      </span>
      <span className={ACTION_TILE_LABEL}>{t(added ? "tile_added" : "add")}</span>
    </Pressable>
  );
}

/** The pill over the map. MapPane mounts it only while the route has a stop. */
export function VisitRoutePill() {
  const t = useTranslations("map.route");
  const stops = useRouteStops();
  const [open, setOpen] = useState(false);
  const pill = useRef(/** @type {HTMLButtonElement | null} */ (null));
  useRouteRefresh(stops, routeStopFor);
  useEffect(() => {
    // The desktop and the phone map each hold a pill; only the one on screen answers.
    const show = () => { if (pill.current?.getClientRects().length) setOpen(true); };
    window.addEventListener(OPEN_ROUTE, show);
    return () => window.removeEventListener(OPEN_ROUTE, show);
  }, []);
  return (
    <>
      <Pressable
        ref={pill}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        data-testid="map-route-pill"
        className="min-h-touch bg-surface-floating border border-border rounded-full px-3 min-[360px]:px-5 py-2.5 text-sm font-medium hover:bg-green-50 transition flex items-center gap-2 focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Path size={18} weight="bold" className="text-primary" aria-hidden="true" />
        {t("pill", { count: stops.length })}
      </Pressable>
      {/* On <body>: inside the pane it would sit under the site header, and
          take the pill strip's pointer-events-none. */}
      {open && createPortal(<VisitRouteDialog stops={stops} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}
