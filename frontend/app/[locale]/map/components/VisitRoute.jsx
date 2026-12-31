// @ts-check
"use client";

/**
 * Module:   VisitRoute
 * Purpose:  A day of visits from the map (MEH-4784): pick up to 4 businesses,
 *           set their order, open one driving route in Google Maps.
 *           - VisitRouteTile: the add / remove action in the picked card's
 *             action row (MapPickedCardPanel.jsx, phone and computer).
 *           - VisitRoutePill: «המסלול שלי · N» over the map, and its dialog.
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
 *           VisitStopHours.jsx.
 * History:  MEH-4784 (creation).
 */
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { ArrowUp, Path, X } from "@phosphor-icons/react";

import { GoogleMapsGlyph } from "@/components/NavAppGlyphs";
import Button, { buttonLook } from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import ExternalLink from "@/components/ui/ExternalLink";
import Heading from "@/components/ui/Heading";
import IconButton from "@/components/ui/IconButton";
import StepNumber from "@/components/ui/StepNumber";
import Link from "@/components/ui/Link";
import Pressable from "@/components/ui/Pressable";
import { ACTION_TILE, ACTION_TILE_FACE, ACTION_TILE_LABEL, OVERLAY_ICON_SIZE } from "@/components/ui/overlay-icon-button";
import RowList from "@/components/ui/RowList";
import { trackEvent } from "@/lib/analytics";
import { coordsNavLinks, routeNavLink } from "@/lib/nav-links";
import { offerUndo } from "@/lib/offer-undo";
import { pointNameParts } from "@/lib/pickup-point-name";
import { producerPath } from "@/lib/producer-path";
import { showToast } from "@/lib/toast";
import {
  addRouteStop,
  clearRoute,
  getRouteStops,
  moveRouteStopUp,
  putRouteStopsBack,
  removeRouteStop,
  useRouteStops,
} from "@/lib/visit-route";
import useRouteRefresh from "../state/useRouteRefresh";
import { isExactPoint, isPickupPoint, panelPoint } from "./MapPickupPointPanel";
import VisitStopHours from "./VisitStopHours";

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
      {open && createPortal(<RouteDialog stops={stops} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

/**
 * The name and its place, one 44px target. The place is part of the link's
 * name: a shop and its market stand share the first line.
 * @param {{ stop: import("@/lib/visit-route").RouteStop, onClose: () => void }} props
 */
function StopName({ stop, onClose }) {
  const lines = (
    <>
      <span className={`truncate own-direction font-medium text-text ${stop.path ? "underline decoration-primary/35 underline-offset-4" : ""}`}>{stop.name}</span>
      {stop.place && <span className="truncate text-xs text-fg-muted">{stop.place}</span>}
    </>
  );
  const look = "flex min-h-11 flex-col justify-center";
  if (!stop.path) return <span className={look}>{lines}</span>;
  // Opening the list does not load every stop's page (MEH-4467, BusinessLink.jsx).
  return <Link href={stop.path} prefetch={false} onClick={onClose} className={`${look} no-underline`}>{lines}</Link>;
}

/** @param {{ stops: import("@/lib/visit-route").RouteStop[], onClose: () => void }} props */
function RouteDialog({ stops, onClose }) {
  const t = useTranslations("map.route");
  const tMini = useTranslations("map.mini");
  const tCommon = useTranslations("common");
  const tError = useTranslations("error");
  const titleId = useId();
  const [announce, setAnnounce] = useState("");
  /** The stop just taken out, until the next one or until the list closes. */
  const [gone, setGone] = useState(/** @type {{ before: import("@/lib/visit-route").RouteStop[], key: string, full?: boolean } | null} */ (null));
  const href = routeNavLink(stops);

  /** @param {string} message @param {string[]} keys */
  const canUndo = (message, keys) =>
    offerUndo({
      message,
      label: tCommon("undo"),
      failed: t("full"),
      retry: tError("retry"),
      undo: () => putRouteStopsBack(stops, keys),
    });

  /** @param {string} key */
  const remove = (key) => {
    removeRouteStop(key);
    if (getRouteStops().length === 0) {
      canUndo(t("removed"), [key]);
      onClose();
      return;
    }
    // A toast lies under the open list, so «ביטול» is said inside it.
    setGone({ before: stops, key });
    // The pressed button left with its row, so focus goes to the title.
    document.getElementById(titleId)?.focus();
  };
  const putBack = () => {
    if (!gone) return;
    setGone(putRouteStopsBack(gone.before, [gone.key]) ? null : { ...gone, full: true });
    document.getElementById(titleId)?.focus();
  };
  /** @param {import("@/lib/visit-route").RouteStop} stop @param {number} index */
  const moveUp = (stop, index) => {
    if (index === 0) return;
    moveRouteStopUp(stop.key);
    setAnnounce(t("moved", { name: stop.name, position: index }));
  };

  return (
    <Dialog
      onClose={onClose}
      labelledBy={titleId}
      mobileSheet
      testId="map-route-dialog"
      className="p-5"
      fallbackFocus={() => document.getElementById("main-content")}
    >
      <div className="flex items-center justify-between gap-3">
        <Heading level={2} id={titleId} tabIndex={-1} className="focus:outline-none">{t("title")}</Heading>
        <IconButton label={tCommon("aria.close")} onClick={onClose} className="w-11 h-11 -me-2 grid place-items-center rounded-full text-text hover:bg-green-50 focus-ring">
          <X size={20} aria-hidden="true" />
        </IconButton>
      </div>
      <p className="mt-1 text-sm text-fg-muted">{t(stops.length > 1 ? "intro_many" : "intro_one")}</p>
      <RowList as="ol" edge="lines" className="mt-3">
        {stops.map((stop, i) => (
          <li key={stop.key} data-testid="map-route-stop" className="flex items-center gap-3 py-2">
            <StepNumber n={i + 1} spoken />
            {/* The link closes the list: the map page is kept alive behind the
                next page, and would come back with it still open. */}
            <div className="min-w-0 flex-1">
              <StopName stop={stop} onClose={onClose} />
              <VisitStopHours live={stop.live} />
            </div>
            {/* The first row keeps the button, off: taking it away would drop
                focus after a stop is moved to the top. */}
            {stops.length > 1 && (
              <IconButton
                label={t("move_up", { name: stop.name })}
                aria-disabled={i === 0}
                onClick={() => moveUp(stop, i)}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-primary hover:bg-green-50 focus-ring aria-disabled:opacity-50"
              >
                <ArrowUp size={18} weight="bold" aria-hidden="true" />
              </IconButton>
            )}
            <IconButton
              label={t("remove", { name: stop.name })}
              onClick={() => remove(stop.key)}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-text hover:bg-green-50 focus-ring"
            >
              <X size={18} aria-hidden="true" />
            </IconButton>
          </li>
        ))}
      </RowList>
      <div role="status" className="flex items-center justify-between gap-3 text-sm text-text">
        {gone && <p>{t(gone.full ? "full" : "removed")}</p>}
        {gone && !gone.full && <Button variant="text" size="sm" onClick={putBack} data-testid="map-route-undo">{tCommon("undo")}</Button>}
      </div>
      <p role="status" className="sr-only">{announce}</p>
      <p className="mt-3 text-sm text-fg-muted">{t("check_hours")}</p>
      {href && (
        <ExternalLink
          href={href}
          newTab
          data-testid="map-route-google"
          onClick={() => trackEvent("visit_route_open", { stops: stops.length })}
          className={`${buttonLook("primary", "lg")} mt-4 w-full`}
        >
          <GoogleMapsGlyph />
          {tMini("open_in_google_aria")}
        </ExternalLink>
      )}
      <Button
        variant="text"
        size="sm"
        className="mt-1 w-full"
        data-testid="map-route-clear"
        onClick={() => {
          clearRoute();
          canUndo(t("cleared"), stops.map((s) => s.key));
          onClose();
        }}
      >
        {t("clear")}
      </Button>
    </Dialog>
  );
}
