// @ts-check
"use client";

/**
 * Module:   VisitRouteDialog
 * Purpose:  The open list of «המסלול שלי» on the map (MEH-4784): order the
 *           stops, take one out, open the route in Google Maps. In its own
 *           file so the map page downloads it only when it is opened.
 * Does NOT: decide what a stop is or when the list opens (VisitRoute.jsx).
 * Related:  VisitRoute.jsx, VisitStopHours.jsx, lib/visit-route.js.
 * History:  taken out of VisitRoute.jsx (MEH-4467).
 */
import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowUp, X } from "@phosphor-icons/react";

import { GoogleMapsGlyph } from "@/components/NavAppGlyphs";
import Button, { buttonLook } from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import ExternalLink from "@/components/ui/ExternalLink";
import Heading from "@/components/ui/Heading";
import IconButton from "@/components/ui/IconButton";
import Link from "@/components/ui/Link";
import StepNumber from "@/components/ui/StepNumber";
import { trackEvent } from "@/lib/analytics";
import { routeNavLink } from "@/lib/nav-links";
import { offerUndo } from "@/lib/offer-undo";
import { clearRoute, getRouteStops, moveRouteStopUp, putRouteStopsBack, removeRouteStop } from "@/lib/visit-route";
import VisitStopHours from "./VisitStopHours";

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
export default function VisitRouteDialog({ stops, onClose }) {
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
      <ol className="mt-3 divide-y divide-border border-y border-border">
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
      </ol>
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
