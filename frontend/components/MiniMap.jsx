// @ts-check
/// <reference path="../types/leaflet-plugins.d.ts" />
"use client";

import { acquireScrollLock } from "@/lib/scroll-lock";
import { tabStops } from "@/lib/tab-stops";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, Marker, Tooltip, useMap } from "react-leaflet";
import RemountWhenShown from "@/components/RemountWhenShown";
import BasemapTiles from "@/components/BasemapTiles";
import { useTranslations } from "next-intl";
import { ArrowsOut, X } from "@phosphor-icons/react";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import "@/lib/leaflet-zoom-teardown";
import { styleForProducer } from "@/lib/category-registry";
import { PIN_SHADOW } from "@/lib/basemap";
import { categoryGlyphSvg } from "@/lib/marker-glyph";
import { useFocusReturn } from "@/lib/use-focus-return";
import { useVisualViewportBox } from "@/lib/use-visual-viewport-box";
import { MiniMapNavRow } from "@/components/NavAppGlyphs";
import { coordsNavLinks } from "@/lib/nav-links";
import { MINI_MAP_HEIGHT, isApproximateTarget, isUsableCoord, resolveMiniMapCenter, toUsablePoints } from "@/lib/mini-map-points";
import { spreadPins } from "@/lib/mini-map-spread";
import Pressable from "@/components/ui/Pressable";
import useBackCloses from "@/lib/use-back-closes";

// Fix Leaflet's broken default icon paths in Next.js/webpack builds.
// MEH-1834: served from /public/leaflet instead of a third-party CDN — three
// external requests on an above-the-fold surface, and a supply-chain
// dependency we do not control, for assets that ship inside the leaflet
// package we already install. The files are copied verbatim from
// node_modules/leaflet@1.9.4/dist/images — the same version the previous
// hardcoded URLs pinned, so the rendered markers are byte-identical.
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconUrl: "/leaflet/marker-icon.png",
  iconRetinaUrl: "/leaflet/marker-icon-2x.png",
  shadowUrl: "/leaflet/marker-shadow.png",
});

// MEH-1611 chunk 2: the business's OWN points, rendered on its own page.
//
// This is the store-locator half of the ticket. /map is a discovery surface, so
// there a selected business only DEMOTES its neighbours (chunk 1) — the full
// isolation lives here, on the entity page, where "only this business" is the
// correct and expected answer. Foreign pins are impossible by construction:
// the component is handed one producer's `locations[]` and never fetches.
const SINGLE_POINT_ZOOM = 14;
const FIT_MAX_ZOOM = 15;
const FIT_PADDING_PX = 28;
const PRIMARY_PIN_PX = 32;
const SECONDARY_PIN_PX = 24;

// MEH-1659 — the expand (inline) and close (overlay) buttons share the map's
// control layer, and its geometry is PHYSICAL: Leaflet pins its +/− control to
// the container's top-LEFT in both directions, and react-leaflet exposes no
// logical position for it. A logical `start-*` button would therefore sit on
// top of +/− in `/en` (dir="ltr", app/[locale]/layout.js:189) and a logical
// `end-*` one would do the same in Hebrew — a physical side is the only value
// that clears the control in BOTH locales. This is the documented
// "Map geographic controls" exception in .claude/rules/rtl.md.
//
// In Hebrew (the primary surface) physical-right IS the inline start, so the
// expand button lands at top-start exactly as specced. The close button uses
// the same corner rather than the opposite one: it is where the finger already
// went to open the overlay, and top-end there is the +/− corner.
const MAP_BUTTON_POSITION = "absolute top-3 right-3"; // rtl-ok: map control layer, see above
// MEH-2148: this was `z-[1000]` — a PAGE-level token — on a button that only
// ever needs to outrank its own map. `relative` alone does not create a stacking
// context, so the value escaped to the root and painted over the producer page's
// StickyContactBar (`z-[598]`, fixed): measured at 88.5% of the bar width, the
// expand button won `elementFromPoint` over the primary CTA. Both callers now sit
// inside a stacking context of their own — the inline wrapper below carries
// `isolate`, the overlay is `fixed … z-[1150]` — so a LOCAL value is sufficient
// and cannot reach the page scale again.
const MAP_BUTTON_STYLE =
  "z-10 flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface text-primary shadow-lg transition hover:bg-green-50 focus-visible:ring-2 focus-visible:ring-primary";

// pickup / market_stand are the business's satellite points; a branch (and any
// unknown kind) is the business itself. Same split as the /map fan-out
// (MEH-1412) so a pin means the same thing on both surfaces.
function isSecondaryKind(kind) {
  return kind === "pickup" || kind === "market_stand";
}

// MEH-1682 — an unparameterised Tooltip inherits Leaflet's `direction: 'auto'`,
// which chooses a horizontal side by comparing the marker's container x against
// the map centre. Under `html { direction: rtl }` (globals.css) that
// computation is wrong upstream: the tooltip renders detached beside the pin,
// with a lateral gap and no arrow touching anything. Leaflet #7201 — open since
// 2020, still present in the 1.9.4 we ship. Pinning an explicit VERTICAL
// direction sidesteps the horizontal decision entirely, which is both the
// upstream workaround and the pattern already in this repo.
// REUSES: frontend/components/HomepageMiniMap.jsx:262 — same `direction="top"`
// + negative-y offset idiom.
//
// That file is NOT a bug-free control group, though it was read as one: the
// lateral half of this bug is a CSS-origin problem on `.leaflet-tooltip`
// itself (see globals.css, MEH-1682), so it displaced the homepage tooltips by
// their own width too. It escaped only the VERTICAL half, because it already
// pinned a direction. The globals.css rule fixes both surfaces at once; this
// prop pair is what stops THIS map from also picking a broken horizontal side.
// Derived from the shared class + shared mechanism — not measured on the
// homepage, whose map would not render under the sandbox's API mocks.
//
// The offset is what keeps the tooltip OFF the pin rather than on top of it:
// iconAnchor is the pin's CENTRE (locationIcon() below), so the tooltip has to
// rise by half the pin plus a small breath. Two pin sizes → two offsets; using
// one value for both would bury the tooltip inside the 32px primary pin.
const TOOLTIP_GAP_PX = 2;
const PRIMARY_TOOLTIP_OFFSET_Y = -(PRIMARY_PIN_PX / 2 + TOOLTIP_GAP_PX);
const SECONDARY_TOOLTIP_OFFSET_Y = -(SECONDARY_PIN_PX / 2 + TOOLTIP_GAP_PX);

// REUSES: frontend/components/MapComponent.jsx:94-306 — same visual language
// (category colour + glyph from styleForProducer, filled circle for the
// business, hollow ring for a satellite point) built from the same shared
// primitives. Deliberately NOT imported from there: MapComponent pulls in
// leaflet.markercluster + its CSS, and a business page must not ship the whole
// clustering engine to draw ten static pins. The selection/hover/visited states
// are dropped too — nothing on this map is selectable.
// Inline hex is the documented Leaflet divIcon exception (raw HTML string, no
// Tailwind): #fff = surface.
function pinSize(location) {
  return isSecondaryKind(location?.kind) ? SECONDARY_PIN_PX : PRIMARY_PIN_PX;
}

// `move`: where the pin is drawn relative to its point (usePinMoves). The
// tooltip opens from the pin, not from the bare point beside it.
function locationIcon(location, producer, move) {
  const secondary = isSecondaryKind(location?.kind);
  const { color, icon: GlyphIcon } = styleForProducer(producer);
  const size = pinSize(location);
  const inner = secondary
    ? categoryGlyphSvg(GlyphIcon, { color, weight: "regular", size: 13 })
    : categoryGlyphSvg(GlyphIcon);
  const html = `
    <div style="
      width:${size}px;height:${size}px;border-radius:50%;
      background:${secondary ? "#fff" : color};
      border:2px solid ${secondary ? color : "#fff"};
      box-shadow:${PIN_SHADOW};
      display:flex;align-items:center;justify-content:center;
    ">${inner}</div>`;
  return L.divIcon({
    html,
    className: `mehamakor-minimap-pin${secondary ? " mehamakor-minimap-pin-secondary" : ""}`,
    iconSize: [size, size],
    iconAnchor: [size / 2 - move.dx, size / 2 - move.dy],
    tooltipAnchor: [move.dx, move.dy],
  });
}

// MEH-4452: isUsableCoord / toUsablePoints / isApproximateTarget live in
// lib/mini-map-points.js, shared with the SSR placeholder (MiniMapLazy) so
// both decide the same box.

// Frame every point the business has. lat/lng here are geographic values, not
// layout directions — the RTL logical-property rule does not apply (documented
// exception, .claude/rules/rtl.md "Map geographic controls").
function FitToPoints({ points, zoom, refitKey = "" }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 0) return;
    // MEH-4194: no animation. RemountWhenShown removes this map when the page
    // is hidden (Back), and Leaflet 1.9.4 ends a zoom animation from a 250 ms
    // timer that reads the removed pane: «e._leaflet_pos» on WebKit.
    if (points.length === 1) {
      map.setView([points[0].lat, points[0].lng], zoom, { animate: false });
      return;
    }
    map.fitBounds(
      points.map((point) => [point.lat, point.lng]),
      { padding: [FIT_PADDING_PX, FIT_PADDING_PX], maxZoom: FIT_MAX_ZOOM, animate: false },
    );
    // MEH-3509: `refitKey` changes when the overlay's visible box does — the
    // map was first sized against inset-0, so it frames again in the real box.
  }, [map, points, zoom, refitKey]);
  return null;
}

// Two close points on a zoomed-out map would draw one pin over the other, and
// the covered one is too small to tap (WCAG 2.5.8). Worked out again on every
// zoom: a pan moves all pins together.
/** @param {{ lat: number, lng: number, kind?: string, is_primary?: boolean }[]} points */
function usePinMoves(points) {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());
  useEffect(() => {
    const read = () => setZoom(map.getZoom());
    map.on("zoomend", read);
    return () => {
      map.off("zoomend", read);
    };
  }, [map]);
  return useMemo(
    () =>
      spreadPins(
        points.map((point) => {
          const { x, y } = map.project([point.lat, point.lng], zoom);
          return { x, y, size: pinSize(point), primary: point.is_primary === true };
        }),
      ),
    [map, points, zoom],
  );
}

// One pin per point, with its label (and opening hours when the row carries
// them). The tooltip is hover-only, which is a desktop affordance — the
// authoritative, tap-reachable version of the same information is the pickup
// list DeliveryBlock renders in text directly beside this map (MEH-1512), so
// nothing here is reachable only by hovering.
function LocationPins({ points, producer, fallbackLabel, onExpand }) {
  const moves = usePinMoves(points);
  return points.map((location, index) => {
    const label = location.label || fallbackLabel;
    // MEH-1682: the same split locationIcon() uses to SIZE the pin, recomputed
    // here because the tooltip's offset has to clear the pin it sits above.
    const secondary = isSecondaryKind(location.kind);
    return (
      <Marker
        key={location.id ?? `${location.lat}-${location.lng}-${index}`}
        position={[location.lat, location.lng]}
        icon={locationIcon(location, producer, moves[index])}
        // MEH-1659: a pin tap expands, same as a tap on the canvas. Leaflet
        // delivers a marker click to the MARKER and not to the map, so the
        // canvas handler below cannot cover this case (same split as
        // HomepageMiniMap.jsx:253-260). `undefined` in the overlay, where the
        // pins are already at their destination.
        eventHandlers={onExpand ? { click: onExpand } : undefined}
        // MEH-1619: `title` only. An `alt` here would be type-valid and inert:
        // Leaflet applies it ONLY when the icon element is an <img>
        // (`if (icon.tagName === 'IMG') { icon.alt = options.alt || '' }`,
        // leaflet-src.js:7907-7909), and a divIcon renders a <div>. Measured on
        // the live page: the pin element is a DIV with no alt attribute at all.
        // `title` is applied to any element (:7903) — measured present.
        title={label}
        // On the small map every pin does what the expand button does, so the
        // pins are not buttons of their own: two close points were two touch
        // targets on top of each other (WCAG 2.5.8, axe target-size, MEH-4467).
        // In the opened map each pin is reached by keyboard and shows its name.
        keyboard={!onExpand}
      >
        <Tooltip
          direction="top"
          offset={[0, secondary ? SECONDARY_TOOLTIP_OFFSET_Y : PRIMARY_TOOLTIP_OFFSET_Y]}
        >
          <span className="font-medium">{label}</span>
          {location.opening_hours && (
            <>
              <br />
              <span>{location.opening_hours}</span>
            </>
          )}
        </Tooltip>
      </Marker>
    );
  });
}

// MEH-1659: the inline preview and the fullscreen overlay are the SAME map with
// opposite gesture policies, so one component owns both states rather than a
// disable-only helper plus an implicit "whatever Leaflet defaults to".
//
// Inline (`interactive={false}`): every gesture off, so a swipe that starts on
// the map scrolls the PAGE — no scroll-trap inside a 300px box. Zoom is still
// reachable there, but through the +/− control, which calls map.zoomIn() and
// does not go through any of these handlers.
// Overlay (`interactive`): everything on — that surface is the map, so a swipe
// SHOULD pan it.
//
// `tap` is listed because the old disable-list carried it; Leaflet 1.9.4 ships
// no such handler (only TapHold, leaflet-src.js:14421), so the guard below is
// what keeps that entry inert instead of a TypeError. Native `click` fires on
// touch regardless — nothing intercepts a tap.
const INTERACTION_HANDLERS = [
  "dragging",
  "touchZoom",
  "doubleClickZoom",
  "scrollWheelZoom",
  "boxZoom",
  "keyboard",
  "tap",
];

function InteractionMode({ interactive }) {
  const map = useMap();
  useEffect(() => {
    for (const name of INTERACTION_HANDLERS) {
      const handler = map[name];
      if (!handler) continue;
      if (interactive) handler.enable();
      else handler.disable();
    }
  }, [map, interactive]);
  return null;
}

// MEH-3509: the overlay follows the visible window (useVisualViewportBox), so
// its size can change while the map is up. Leaflet only re-measures on a
// window resize, so a changed box is pushed to it here. `box` is null inline.
function boxKey(box) {
  return box ? `${box.width}x${box.height}` : "";
}

function InvalidateOnBox({ box }) {
  const map = useMap();
  const key = boxKey(box);
  useEffect(() => {
    if (key) map.invalidateSize();
  }, [map, key]);
  return null;
}

// MEH-1659: a tap on the map BACKGROUND expands it. Leaflet's own controls call
// DomEvent.disableClickPropagation on their containers — zoom buttons at
// leaflet-src.js:5559-5560, attribution at :5774 — so pressing +/− or the OSM
// link never reaches this handler and never opens the overlay.
// REUSES: frontend/components/HomepageMiniMap.jsx:104-115 (same canvas-click
// idiom, different destination).
function CanvasClickToExpand({ onExpand }) {
  const map = useMap();
  useEffect(() => {
    if (!onExpand) return undefined;
    map.on("click", onExpand);
    return () => {
      map.off("click", onExpand);
    };
  }, [map, onExpand]);
  return null;
}

// MEH-2944: brings a dropped pin back into the frame. Without it a pin let go
// at the edge stays half cut, and one moved on the full-screen map can end up
// outside the inline map, which cannot be panned. Leaflet's own `panInside`
// moves nothing when the pin is already in view.
/** @type {import("leaflet").PanInsideOptions} */
const PIN_ROOM = { paddingTopLeft: [24, 48], paddingBottomRight: [24, 24] };

function KeepPinInView({ lat, lng }) {
  const map = useMap();
  useEffect(() => {
    map.panInside([Number(lat), Number(lng)], PIN_ROOM);
  }, [map, lat, lng]);
  return null;
}

// MEH-2944: the pin an owner drags. The drawing stays Leaflet's 25x41 marker
// with its tip on the same point; transparent padding widens what a finger can
// grab to 45x51 (docs/DESIGN.md «Interactive sizing minimums»: 44 on a phone).
// `!` because leaflet.css sets `padding: 0` on every marker image. Built on
// demand, so a map nobody drags on keeps the default icon.
function grabbablePin() {
  return L.icon({
    iconUrl: "/leaflet/marker-icon.png",
    iconRetinaUrl: "/leaflet/marker-icon-2x.png",
    shadowUrl: "/leaflet/marker-shadow.png",
    iconSize: [45, 51],
    iconAnchor: [22, 46],
    shadowSize: [41, 41],
    shadowAnchor: [12, 41],
    className: "box-border !px-2.5 !py-[5px]",
  });
}

// MEH-2182: which Leaflet events the single-point marker binds. Drag and
// tap-to-expand are mutually exclusive by design — see the comment on the
// Marker below for why the click is dropped rather than kept alongside.
// Written as a statement rather than a nested ternary in the JSX: the three
// arms are a decision, and a decision reads better with a name on it.
function singlePointHandlers({ draggableMarker, onMarkerDragEnd, onExpand }) {
  if (draggableMarker) {
    return {
      dragend: (event) => {
        // Off the event target, never off props: props still carry the OLD
        // point at the moment the drag ends.
        const { lat: nextLat, lng: nextLng } = event.target.getLatLng();
        onMarkerDragEnd?.({ lat: nextLat, lng: nextLng });
      },
    };
  }
  if (onExpand) return { click: onExpand };
  return undefined;
}

// MEH-1659: the map itself, rendered identically inline and in the overlay —
// same tiles, same attribution, same pins, same framing. Only `interactive` and
// `onExpand` differ, so the two surfaces cannot drift into showing different
// data. `mapKey` gives the overlay its own MapContainer instance: Leaflet must
// measure a container that already has its final size, and the overlay's box
// only exists once it is open.
//
// `isolate` on the container keeps Leaflet's own z scale (panes 400, controls
// 1000 — leaflet.css) INSIDE the map, so the expand/close button's `z-10`
// sibling outranks every tile. Without it the map pane (`z-index: 400`)
// competes with that button in the parent's stacking context and wins: the
// button stayed visible only over the grey not-yet-loaded area, and vanished as
// soon as a pan or zoom put tiles under it — the overlay lost its only exit.
/** @param {{ box?: { top: number, left: number, width: number, height: number } | null, interactive?: boolean, onExpand?: () => void, mapKey?: string, center: { lat: number | string, lng: number | string }, points?: object[], lat?: number | string, lng?: number | string, name?: string, fallbackLabel?: string, producer?: import("@/types/entities").ProducerSummary, zoom?: number, draggableMarker?: boolean, onMarkerDragEnd?: (pos: { lat: number, lng: number }) => void }} props */
function MapSurface({ box = null, interactive, onExpand, mapKey, center, points, lat, lng, name, fallbackLabel, producer, zoom, draggableMarker, onMarkerDragEnd }) {
  // Memoised: a new icon object makes react-leaflet swap the pin's element.
  const pinIcon = useMemo(() => (draggableMarker ? grabbablePin() : undefined), [draggableMarker]);
  return (
    // MEH-3987: a fresh map each time the page it sits on is shown again.
    <RemountWhenShown>
    <MapContainer
      key={mapKey}
      className="isolate"
      center={[Number(center.lat), Number(center.lng)]}
      zoom={zoom}
      style={{ height: "100%", width: "100%" }}
    >
      {/* MEH-1633: a falsy `attributionControl` prop used to sit on the
          container above. It DELETES the control that the sibling
          `attribution` prop below feeds — the prop stayed type-valid and
          the string stayed right here in the source, so nothing errored
          and review read the attribution as present. The rendered mini-map
          carried ZERO `.leaflet-control-attribution` elements: an ODbL /
          OSM tile-policy violation with a real tile-blocking risk.
          react-leaflet defaults the prop to true, so its ABSENCE is the
          fix — do not re-add it in any form;
          scripts/checks/map-attribution-guard.sh reds the PR if you do.
          MEH-1659: `zoomControl` is now absent for the same reason and by
          the same mechanism — its default is true, and the +/− buttons are
          the inline preview's only zoom affordance.
          The credit itself comes from lib/basemap.js, one text for every map:
          legal text, never translated. */}
      <BasemapTiles />
      {/* MEH-1611: one pin per point of THIS business — branch → filled
          category pin, pickup / market_stand → hollow outline. When the
          business has no locations[] rows we keep the original single
          default-icon marker, so /events and /experiences (which pass no
          locations at all) render exactly as before. */}
      {/* MEH-2182: `draggableMarker` applies to the SINGLE-point path below and
          nowhere else. A business with locations[] rows has many pins and no
          single "the" point to move, so a consumer passing both would get a
          silently inert prop — say so here rather than let the next reader
          discover it from a non-dragging pin. */}
      {points.length > 0 ? (
        <LocationPins
          points={points}
          producer={producer}
          fallbackLabel={fallbackLabel}
          onExpand={onExpand}
        />
      ) : (
        <Marker
          position={[Number(lat), Number(lng)]}
          title={name}
          // MEH-2182: opt-in drag. `draggable` is undefined for every consumer
          // that does not ask, and react-leaflet treats undefined as false, so
          // the four untouched mounts render byte-identically.
          //
          // Marker dragging is `marker.dragging`, a DIFFERENT handler from the
          // `map.dragging` that InteractionMode disables — so the pin is
          // draggable on the inline (non-interactive) surface without the map
          // panning underneath it.
          //
          // `click: onExpand` is dropped while draggable: on the inline map a
          // tap expands to fullscreen, and a pin the seller is trying to drag
          // must not throw her into an overlay. Leaflet suppresses the click
          // that follows a real drag, but a slightly-imprecise tap is exactly
          // what this seller is doing, so we do not rely on that.
          draggable={draggableMarker || undefined}
          {...(pinIcon ? { icon: pinIcon } : {})}
          // MEH-2944: a drag that reaches the frame's edge moves the map along,
          // so a point outside the first view is reachable in one drag even on
          // the inline map, whose own panning is off. Half of Leaflet's default
          // speed (10): at the default it crossed 11 km in about a second.
          autoPan={draggableMarker || undefined}
          autoPanSpeed={draggableMarker ? 5 : undefined}
          eventHandlers={singlePointHandlers({ draggableMarker, onMarkerDragEnd, onExpand })}
        />
      )}
      {draggableMarker && points.length === 0 && <KeepPinInView lat={lat} lng={lng} />}
      {/* MEH-3509: before FitToPoints, so a re-fit reads the new size. */}
      <InvalidateOnBox box={box} />
      <FitToPoints points={points} zoom={zoom} refitKey={boxKey(box)} />
      <InteractionMode interactive={interactive} />
      <CanvasClickToExpand onExpand={onExpand} />
    </MapContainer>
    </RemountWhenShown>
  );
}

/**
 * Static mini map + Waze / Google navigation buttons.
 *
 * MEH-1334 chunk 3: no longer renders its own <section>/heading — it lives
 * inside the merged "הגעה ומיקום" location section (ProducerSections owns
 * the heading and the address line). Deep links unchanged: Waze universal
 * link (NOT waze://) + Google dir API (revision-1 #9).
 *
 * MEH-1659: the inline map gains +/− and stops being frozen, and any tap on it
 * opens a fullscreen overlay where every gesture works. All three consumers
 * (producer / events / experiences) get this through the unchanged props API.
 *
 * @param {{ lat?: number|string, lng?: number|string, name?: string, locations?: object[], producer?: import("@/types/entities").ProducerSummary, zoom?: number, showNavigation?: boolean, draggableMarker?: boolean, compact?: boolean, onMarkerDragEnd?: (pos: { lat: number, lng: number }) => void }} props
 */
export default function MiniMap({
  lat,
  lng,
  name,
  locations,
  producer = null,
  // MEH-1808: both default to today's behaviour, so the producer / events /
  // experiences mounts stay byte-identical — the register confirmation map is
  // the only caller that overrides either. `zoom` because a street-level
  // confirmation needs ~16 where a business page wants neighbourhood context;
  // `showNavigation` because "navigate to your own address" is meaningless in a
  // signup form. Guarded by MiniMap.test.jsx — the defaults are asserted, not
  // assumed.
  zoom = SINGLE_POINT_ZOOM,
  showNavigation = true,
  // MEH-2182: opt-in, and off by default. Absent → this component behaves
  // exactly as it did for every existing consumer.
  draggableMarker = false,
  // MEH-2944: a shorter frame on a phone, so a form's buttons stay near its map.
  // The classes are repeated in MiniMapLazy.jsx (Tailwind does not scan lib/).
  compact = false,
  onMarkerDragEnd,
}) {
  const t = useTranslations("map.mini");

  // MEH-1611: every usable point the business owns. Memoised so FitToPoints'
  // effect keys on the data, not on a fresh array identity each render.
  const points = useMemo(() => toUsablePoints(locations), [locations]);

  const hasCoords = isUsableCoord(lat, lng);

  // MEH-1659 — fullscreen overlay state. Declared BEFORE the early return
  // below: hooks may not sit behind a conditional.
  const [expanded, setExpanded] = useState(false);
  const overlayRef = useRef(null);
  const closeRef = useRef(null);
  // Stable identities — CanvasClickToExpand's effect keys on the callback, and
  // a fresh arrow each render would re-bind the Leaflet listener every time.
  const expand = useCallback(() => setExpanded(true), []);
  const collapse = useCallback(() => setExpanded(false), []);
  useBackCloses(expanded, collapse); // the phone's Back leaves full screen (Sapir 22/12)
  // MEH-3509: the visible window, so the overlay (and its X) is always on screen.
  const viewportBox = useVisualViewportBox(expanded);

  // Focus returns to whatever opened the overlay once it closes (WCAG 2.4.3).
  // REUSES: frontend/components/LoginPromptModal.jsx:39.
  useFocusReturn(expanded);

  // Esc + Tab-trap + body scroll lock, for as long as the overlay is open.
  // REUSES: frontend/components/LoginPromptModal.jsx:42-77 — same idiom.
  useEffect(() => {
    if (!expanded) return undefined;

    const handleKey = (event) => {
      if (event.key === "Escape") {
        collapse();
        return;
      }
      if (event.key !== "Tab") return;
      // Leaflet's own +/− links and the OSM attribution link are focusable and
      // live inside the overlay, so they are part of the loop by construction.
      const focusables = tabStops(overlayRef.current);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      // MEH-3271: focus that has left the overlay is pulled back in.
      const outside = !overlayRef.current?.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || outside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || outside)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", handleKey);
    closeRef.current?.focus();

    const releaseScroll = acquireScrollLock(document.body);

    return () => {
      window.removeEventListener("keydown", handleKey);
      releaseScroll();
    };
  }, [expanded, collapse]);

  // Absent from the DOM entirely when there is nothing to show — no empty map,
  // no placeholder. Runs BEFORE the camera/nav target below, which dereferences
  // a point.
  //
  // The `!hasCoords && points.length > 0` arm is defensive depth, not a live
  // path from the business page: ProducerSections gates the mount on
  // parseHasLocation() (producer/[id]/lib/info-rows.js), which requires
  // has_physical_location !== false AND a non-null primaryPoint(producer) —
  // since MEH-1938 chunk 5a the lat/lng it passes ARE the primary row's, not a
  // Producer.lat/lng mirror. Do NOT "fix" that gate by widening it to
  // `|| locations?.length` — it would bypass the has_physical_location check and
  // put delivery-only businesses back on a map, which is MEH-213.
  if (!hasCoords && points.length === 0) return null;

  // Widened for STRICT (Sapir, 02/09): "rows exist, none of them primary" must
  // render nothing too. Without this the resolution below is null and the Waze
  // URL two lines on dereferences it — a STRICT edit that ships a TypeError is
  // not STRICT. Absent from the DOM IS the semantic: a business with rows and
  // no primary is a data defect, and a delivery-only business
  // (has_physical_location === false) correctly has no pin at all (MEH-213).
  // The concrete check is `!centerPoint`, immediately after it is computed.

  // Initial camera + navigation target. Prefer the caller's own lat/lng so
  // /events, /experiences, the register flow and LocationsEditor keep the exact
  // target they have today; otherwise the PRIMARY point, and nothing else.
  // FitToPoints re-frames straight after mount when there is more than one.
  //
  // STRICT (Sapir, 02/09): the `is_primary` row or null — no "else the first
  // point". There used to be a `?? points[0]` here, and points[] is in
  // arbitrary DB row order (Producer.locations has no `order_by`,
  // models.py:369), so it could silently make a pickup the navigation target.
  //
  // This arm is defensive depth, not a live path — the comment at :520 says so
  // and it is still true: of the five mount sites only ProducerSections passes
  // `locations`, and it gates the mount on parseHasLocation(producer, pin),
  // which requires pin !== null (ProducerSections.jsx:80), so hasCoords is
  // always true there. Nothing in production reaches the null case. Do not go
  // hunting for a behaviour change; there isn't one.
  // MEH-4452: one resolver, shared with the SSR placeholder (MiniMapLazy).
  const { primaryPoint, centerPoint } = resolveMiniMapCenter(points, lat, lng);
  if (!centerPoint) return null;
  // MEH-2994: one builder for nav links (lib/nav-links.js).
  const { waze: wazeUrl, google: gmapsUrl } = coordsNavLinks(centerPoint.lat, centerPoint.lng) ?? {};
  // MEH-4423: when the target is the business's own «משוער» point (a home),
  // its pin is a ~1 km area: no Waze / Google buttons to a door that isn't it.
  const centerIsApproximate = isApproximateTarget(primaryPoint, centerPoint);

  const surfaceProps = {
    center: centerPoint,
    points,
    lat,
    lng,
    name,
    producer,
    fallbackLabel: name || t("default_label"),
    zoom,
    draggableMarker,
    onMarkerDragEnd,
  };

  // MEH-2182: `mapKey` normally includes lat/lng, so a coordinate change
  // remounts the MapContainer — correct when the point changes underneath the
  // map (a new address picked), and WRONG while the seller is dragging the pin:
  // her own drag would feed new coordinates back, tear the map down and rebuild
  // it under her finger. When the marker is draggable the caller owns the
  // coordinates, so the key drops them and the container survives the drag.
  const coordKeyPart = draggableMarker ? "draggable" : `${lat}-${lng}`;

  return (
    <div>
      {/* `isolate` (isolation: isolate) creates a stacking context so the expand
          button's z stays inside this box. Without it `relative` leaves the
          button competing at page scale — MEH-2148. The fullscreen overlay below
          is a SIBLING of this div, not a child, so it is not trapped by this. */}
      <div
        className={`relative isolate rounded-lg overflow-hidden border border-border ${compact ? "h-52 sm:h-[300px]" : ""}`}
        style={compact ? undefined : { height: MINI_MAP_HEIGHT }}
      >
        <MapSurface
          {...surfaceProps}
          interactive={false}
          onExpand={expand}
          mapKey={`inline-${coordKeyPart}-${points.length}`}
        />
        <Pressable
          type="button"
          onClick={expand}
          aria-label={t("expand_aria")}
          className={`${MAP_BUTTON_POSITION} ${MAP_BUTTON_STYLE}`}
        >
          <ArrowsOut size={24} weight="bold" aria-hidden="true" />
        </Pressable>
      </div>

      {/* Fullscreen overlay. Mounted only while open, so its MapContainer is a
          fresh instance every time — Leaflet sizes itself against a container
          that already has its final box. z-1150 sits above the global header
          (1050) and the cookie banner (1100) and below the filter sheet
          (1200) — .claude/rules/rtl.md § Map z-index tokens. */}
      {expanded && (
        <div
          ref={overlayRef}
          role="dialog"
          aria-modal="true"
          aria-label={t("expanded_aria")}
          className="fixed inset-0 z-minimap-fullscreen bg-surface"
          // MEH-3509: `inset-0` is the LAYOUT viewport. On a pinch-zoomed or
          // drifted iPhone page the visible window is smaller, and the X sat
          // off-screen with no way out. The inline box wins over inset-0;
          // right/bottom go to auto, or an over-constrained box in an RTL
          // document drops `left` (CSS 2.1 §10.3.7) and pins to the right.
          style={viewportBox ? { ...viewportBox, right: "auto", bottom: "auto" } : undefined}
        >
          {/* MEH-2182: `surfaceProps` carries `draggableMarker` / `onMarkerDragEnd`
              here too, so the overlay marker is draggable as well — deliberately.
              This is NOT inert: the expand button at :564 is unconditional
              (`showNavigation` gates only the nav pills below), so the overlay is
              one tap away even for the register caller that passes
              `showNavigation={false}`. A fullscreen map is the better surface for
              placing a pin precisely, and both surfaces write through the same
              callback, so the two cannot disagree. Covered by the (open ×
              draggable) tests in MiniMap.test.jsx — dropping the forwarding here
              reddens exactly one of them. */}
          <MapSurface {...surfaceProps} box={viewportBox} interactive mapKey={`overlay-${coordKeyPart}-${points.length}`} />
          <Pressable
            type="button"
            ref={closeRef}
            onClick={collapse}
            aria-label={t("close_aria")}
            className={`${MAP_BUTTON_POSITION} ${MAP_BUTTON_STYLE}`}
          >
            <X size={24} weight="bold" aria-hidden="true" />
          </Pressable>
        </div>
      )}

      {/* Navigation — brand pill buttons (mockup .navbtn anatomy). MEH-1233 B5:
          Waze next to Google on ALL viewports. Accessible names keep the full
          "open in …" purpose via aria-label (WCAG 2.4.6).
          MEH-1808: `showNavigation` defaults to true, so every pre-existing
          consumer renders this block unchanged. */}
      {/* MEH-4452: the row itself lives in NavAppGlyphs (MiniMapNavRow), so
          the SSR placeholder in MiniMapLazy draws the very same box. */}
      {showNavigation && !centerIsApproximate && (
        <MiniMapNavRow links={{ waze: wazeUrl, google: gmapsUrl }} />
      )}
    </div>
  );
}
