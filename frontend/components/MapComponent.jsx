// @ts-check
/// <reference path="../types/browser-globals.d.ts" />
/// <reference path="../types/leaflet-plugins.d.ts" />
"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "@/lib/leaflet-zoom-teardown";
import "leaflet/dist/leaflet.css";
import "leaflet-defaulticon-compatibility/dist/leaflet-defaulticon-compatibility.css";
import "leaflet-defaulticon-compatibility";
import "leaflet.markercluster";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import { useLocale, useTranslations } from "next-intl";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
import { showToast } from "@/lib/toast";
import { canLocate, getDeviceFix } from "@/lib/locate-city";
import { useLatestRef } from "@/lib/use-latest-ref";
import { CoordSchema } from "@/lib/schemas";
import { styleForProducer } from "@/lib/category-registry";
import { discHtml, openOnKeys, pinIcon, placePin } from "@/lib/map-pin";
import { categoryGlyphSvg } from "@/lib/marker-glyph";
import { mapPinPoints, producerPoints } from "@/lib/producer-points";
import { readMapViewState, writeMapViewState } from "@/lib/map-view-state";
// MEH-3066: business name beside its pin when zoomed in (own module, §16).
import { bindPinLabel, installPinLabels, isPrimaryLocation } from "@/lib/map-pin-labels";
import { COLOR } from "@/lib/color-tokens";
import { chipIconComponent } from "@/lib/chip-icons";
import { offerMarkFor } from "@/lib/map-offer-marks";
import { liftFocusedPin } from "@/lib/map-focus-pan";
import { MARKET } from "@/lib/site-region";
import { PIN_SHADOW, addBasemap, nameMap } from "@/lib/basemap";
import { prefersReducedMotion } from "@/lib/reduced-motion";

/**
 * MapComponent — raw-Leaflet map with custom category-colored markers
 * and clustering. Covers docs/archive/MAP_IMPROVEMENTS.md items #4, #5, #6, #10.
 *
 * Clustering: uses vanilla `leaflet.markercluster` (not
 * react-leaflet-cluster) because this component drives Leaflet
 * directly without react-leaflet.
 *
 * Bug fix (#10): the old marker had Leaflet's default `alt="Marker"`,
 * which on some hover tooltips shows up as "arker" after letter
 * truncation. Now we:
 *   - Set `title: producer.name` for the browser tooltip
 *   - Bind a Leaflet tooltip with the actual name
 *   - Defensively skip producers without name/lat/lng
 *
 * This list used to open with "Set `alt: producer.name` explicitly". That line
 * was wrong from the day it was written — Leaflet only applies `alt` to an <img>
 * icon, and these markers are divIcons, so the option was silently dropped
 * (MEH-1619, measured). `title` is what actually carries the name here; the
 * option itself is gone.
 *
 * Parent communicates via `registerApi` callback (not refs — next/dynamic
 * doesn't reliably forward refs).
 */

// MEH-1568: cluster radius by zoom. Below zoom 11 the map shows a region, so a
// wide 60px grid keeps the country readable; from 11 up the user is inside a
// town and a 40px grid stops neighbouring-but-distinct pins from being welded
// together. Named (not inline) per exec §10 / eslint no-magic-numbers.
const CLUSTER_TIGHT_RADIUS_ZOOM = 11;
const CLUSTER_RADIUS_WIDE = 60;
const CLUSTER_RADIUS_TIGHT = 40;

// MEH-1611: framing a selected business's points. Padding keeps the outermost
// pins off the viewport edge (and clear of the bottom sheet's top edge on
// mobile); the zoom cap stops a tight cluster of points from slamming the
// camera to street level. Named per exec §10 / eslint no-magic-numbers.
const FIT_PADDING_PX = 40;
const FIT_MAX_ZOOM = 15;

// docs/archive/MAP_IMPROVEMENTS.md #5 — category color + icon lookup lives in
// lib/map-categories.js (shared with MapClient since this component is
// dynamically loaded with ssr:false).

/**
 * Circle map pin — S5 FINAL (MEH-763 Chunk 2); no-photo fallback reworked by MEH-936.
 *
 * Anatomy (uniform 36px circle):
 *   - Round photo: producer's first image, square Cloudinary crop, lazy.
 *   - No-photo fallback (MEH-936): the producer's category Phosphor glyph
 *     (white, weight="fill") on the category colour — same mapping as the legend
 *     (MapPane.jsx) + the card dots. Empty/null category → DEFAULT (Leaf on
 *     primary). Replaces the MEH-638 name-monogram.
 *   - Border: 2px primary; selected (active) → 3px primary-dark.
 *   - Verified badge: FROZEN (MEH-762 handoff) — white-on-green ✓, bottom-end.
 *   - Rings: hover → subtle primary; active → primary glow. (MEH-2519 removed
 *     the premium gold ring: no paid visual boost — «אין קידום בתשלום».)
 *   - No "visited" state: MEH-2423 removed the MEH-14 / MEH-1277 grey-out of
 *     recently viewed businesses — on a 36px circle it read as "closed".
 *
 * MEH-936 intentionally OVERRIDES the MEH-763 F2 lock ("category colour/icon
 * only in legend + card dots; markers carry no category colour, so the
 * '≤4 category colours, deuteranopia-safe' rule holds by construction"). The
 * no-photo fallback now carries BOTH the category colour AND its distinct glyph
 * shape — redundant encoding (colour + shape, never colour alone) is the
 * WCAG-recommended way to convey category to colour-blind users, so this
 * strengthens deuteranopia-safety rather than weakening it. Photo markers are
 * unchanged and still carry no category colour.
 *
 * Was a category-colour circle + white Phosphor icon sized 28/32/36 by state.
 */
// Inline hex in the divIcon HTML below is required — Leaflet renders a raw HTML
// string, so Tailwind tokens can't apply. Values map to design tokens:
// #2e6853 = primary, #2E4A2E = primary-dark, #fff = surface, #785a12 = accent.

// MEH-1060 (SEO-14): the marker photo is a meaningful image (the producer),
// not decorative — it needs an alt for image indexing + a11y (matches the
// ProducerCard `alt={producer.name}` pattern). Because the marker HTML is a
// raw string injected via Leaflet's divIcon, producer.name must be
// HTML-attribute-escaped so it can't break out of the alt="..." quotes.
function escapeHtmlAttr(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// MEH-2004: the colour arrives already validated from styleForProducer
// (lib/category-registry.js -> safeCategoryColor). MEH-1998 fixed this file
// alone with a local validator, which left MiniMap + HomepageMiniMap injecting
// the same registry value raw; the check now lives on the single source of
// truth, so all three consumers are covered by construction. Do NOT
// reintroduce a local copy — a second copy is free to drift from the one that
// actually ships.

// MEH-1611: focus-on-select. When one business is selected, every OTHER
// business's pin is DEMOTED (faded + desaturated) rather than removed — the
// Airbnb map-search pattern: the surrounding supply stays legible as context,
// so the map never lies about what is in the area. Anti-pattern (explicitly
// rejected): hiding non-selected pins on a discovery map; full isolation lives
// on the entity page (store-locator pattern), which is this ticket's chunk 2.
//
// The demote itself is pure CSS (globals.css `.mehamakor-map-focused`) driven by
// ONE class toggle on the map container — no per-marker JS, no layer add/remove
// (MEH-1424's O(N²) lesson). The only thing JS must know per marker is whether
// it belongs to the SELECTED business, and that rides here in the divIcon's
// className: Leaflet re-applies the icon every time a marker renders out of a
// cluster, so the flag survives clustering/panning with zero bookkeeping.
const MARKER_WRAP_CLASS = "mehamakor-marker-wrap";
const MARKER_FOCUSED_CLASS = "mehamakor-marker-focused";
const MAP_FOCUSED_CLASS = "mehamakor-map-focused";

function markerWrapClass(active) {
  return active ? `${MARKER_WRAP_CLASS} ${MARKER_FOCUSED_CLASS}` : MARKER_WRAP_CLASS;
}

// MEH-3824: while an offer switch is on, a matching business's pin carries
// that switch's glyph (Sapir 25/11: only while it is on). Top corner, so it
// never sits on the verified tick (bottom). Same divIcon raw-HTML exception
// and physical `top`/`right` as the cluster count dot. Decorative: the switch
// the visitor just turned on already names what the mark means. Drawn on the
// primary pin AND on the secondary one, because a business without a branch is
// shown by its pickup point / market stand alone (mapPinPoints).
function offerMarkHtml(offerKey, { size = 20, glyph = 11, offset = 5 } = {}) {
  const OfferIcon = offerKey ? chipIconComponent(offerKey) : null;
  if (!OfferIcon) return "";
  return `<div data-offer-mark="${offerKey}" aria-hidden="true" style="
        position:absolute;top:-${offset}px;right:-${offset}px;z-index:1;
        width:${size}px;height:${size}px;border-radius:50%;
        background:${COLOR.primary};border:2px solid ${COLOR.surface};box-sizing:border-box;
        box-shadow:0 1px 3px rgba(0,0,0,0.25);
        display:flex;align-items:center;justify-content:center;
        pointer-events:none;
      ">${categoryGlyphSvg(OfferIcon, { size: glyph, weight: "bold" })}</div>`;
}

function createCategoryMarker(
  producer,
  { active = false, hovered = false, approximate = false, offerKey = null } = {},
) {
  // S5 FINAL: all markers are uniform 36px circles; state shows via border +
  // rings, not size (drops the old 28/32/36 size jump).
  const size = 36;
  const isVerified = producer.verification_tier === "verified"; // MEH-766 ch1: doc-verification tier

  // Round photo (square crop), else MEH-936 category-glyph fallback.
  // MEH-1976: this comment used to read "No onerror→fallback swap: strict CSP
  // blocks inline handlers". That was FALSE, and measured so — next.config.js:93
  // ships script-src with 'unsafe-inline' and declares no script-src-attr, so
  // inline handlers do run. Branching on image presence alone was therefore not
  // a CSP constraint, it was an unnecessary limitation, and it left a live
  // Cloudinary 401 (MEH-1925) rendering the browser broken-glyph. There is now
  // an onerror swap below. The glyph + colour come from styleForProducer (the legend's
  // single source of truth); empty/null category degrades to DEFAULT (Leaf on
  // primary). Glyph SVG is memoized in lib/marker-glyph (keyed by component ref).
  // MEH-2010: explicit width — c_fill carries no default cap (cloudinary.js:58-66),
  // so without this the full original is delivered into a 36px circle.
  // This is the one call site with no `sizes` to read and no next/image in
  // front of it: the marker is a raw <img> in a divIcon HTML string, so this
  // URL is exactly what the browser downloads. The container is `size` px
  // square (`:158`, the only value on this path — `createSecondaryMarker`'s 24
  // and the cluster badge's 36 never reach optimizeCloudinary) and the <img>
  // is width:100%;height:100%. 36 CSS px x DPR 2 = 72, matching the repo's
  // explicit-2x convention for direct <img> delivery (OwnerCard.jsx
  // `optimizeWidth={avatarSize * 2}`; RecipeDetail 112/56; ProducerSections
  // 128/64).
  const imgUrl = producer.images?.[0]
    ? optimizeCloudinary(producer.images[0], {
        aspectRatio: IMAGE_RATIOS.square,
        width: 72,
      })
    : null;
  const { color: categoryColor, icon: GlyphIcon } = styleForProducer(producer);
  // raw img: this is an HTML *string* handed to Leaflet's divIcon, not JSX.
  // next/image is a React component and cannot be serialised into it — there
  // is no React tree here to render into. Structural, not a preference.
  const inner = imgUrl
    // MEH-1976: onerror degrades a failed load (the MEH-1925 Cloudinary 401)
    // to the category colour instead of the browser's broken-image glyph. It
    // does NOT restore the category glyph SVG — re-injecting that markup from
    // inside an HTML attribute needs escaping this string cannot do safely, so
    // the pin reads as a clean coloured circle rather than the full empty
    // state. Inline handlers DO fire here: next.config.js:93 ships
    // script-src 'unsafe-inline' (checked, not assumed).
    // MEH-4280: the URL is escaped too. The server accepts only Cloudinary
    // URLs today; a quote in one must still not open a new attribute here.
    ? `<img src="${escapeHtmlAttr(imgUrl)}" loading="lazy" alt="${escapeHtmlAttr(producer.name)}" onerror="this.style.display='none';this.parentNode.style.background='${categoryColor}'" style="width:100%;height:100%;object-fit:cover;display:block;" />`
    : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:${categoryColor};">${categoryGlyphSvg(GlyphIcon)}</div>`;

  // Verified badge — tiny white-on-green checkmark, bottom-right.
  // pointer-events:none prevents intercepting marker clicks.
  // FROZEN (MEH-762 handoff): glyph + semantics kept byte-identical.
  const verifiedBadge = isVerified
    ? `<div style="
        position:absolute;bottom:-2px;right:-2px;z-index:1;
        width:12px;height:12px;border-radius:50%;
        background:${COLOR.primary};border:1.5px solid #fff;
        display:flex;align-items:center;justify-content:center;
        font-size:7px;color:#fff;font-weight:700;line-height:1;
        pointer-events:none;
      ">✓</div>`
    : "";

  const offerMark = offerMarkHtml(offerKey);

  // MEH-953: the photo fills the 36px circle, then a white ring, then a thin
  // primary line; selected (active) → a thicker state-selected line. Drawn as
  // shadows so the circle, its anchor and the verified tick stay where they
  // were. Order matters: the first shadow is painted on top.
  const line = active ? `5.5px ${COLOR["state-selected"]}` : `4px ${COLOR.primary}`;
  const activeRing = active ? ",0 0 0 9px rgba(46,104,83,0.22)" : "";
  const hoverRing = hovered && !active ? ",0 0 0 7px rgba(46,104,83,0.18)" : "";
  // MEH-1412: precision=approximate (e.g. a private home) → soft outer halo so
  // the pin reads as "around here", not a pinpoint address. Inline rgba is the
  // primary token (#2e6853), same divIcon raw-HTML exception noted above.
  // MEH-1569: 7px → 4px. The halo is drawn OUTSIDE the 36px circle, so at 7px it
  // added 14px to the pin's effective footprint (36 → 50) and roughly doubled the
  // overlap area wherever approximate pins sit close together — the density
  // complaint this ticket fixes. 4px keeps the "around here" read without the
  // pile-up. MEH-953: it starts outside the 4px of rings, so 7px here shows 3.
  const approxRing = approximate ? ",0 0 0 7px rgba(46,104,83,0.2)" : "";
  const boxShadow = `0 0 0 2.5px ${COLOR.surface},0 0 0 ${line}${activeRing}${hoverRing}${approxRing},${PIN_SHADOW}`;

  const html = `
    <div style="position:relative;width:${size}px;height:${size}px;">
      <div style="
        width:${size}px;height:${size}px;border-radius:50%;overflow:hidden;
        box-shadow:${boxShadow};
        transition:all 0.18s ease-out;
      ">
        ${inner}
      </div>
      ${verifiedBadge}
      ${offerMark}
    </div>`;

  return pinIcon(html, { size, className: markerWrapClass(active) });
}

// MEH-1412 (MEH-1388 chunk 3): pickup / market_stand points render as a
// SECONDARY outline marker — smaller (24px), hollow (white fill), category-
// colour ring + category glyph in the category colour (weight "regular", not
// the primary's white fill) — so a producer's self-pickup / market points read
// as visually distinct from its primary business pin. No photo, no verified
// badge (a pickup point is a place, not the business identity). Inline hex is
// the same divIcon raw-HTML exception documented above createCategoryMarker.
function createSecondaryMarker(
  producer,
  { active = false, hovered = false, approximate = false, offerKey = null } = {},
) {
  // MEH-1569: 26px → 24px. Against the 36px primary pin (createCategoryMarker,
  // :100 — 36px since the MEH-763 S5 uniform-circle pass), 26px read as "almost
  // the same size", so a business's branch did not stand out from its own pickup
  // points in a dense stack. 24px makes the primary clearly dominant (36 vs 24).
  //
  // DO NOT drop this below 24 — WCAG 2.2 SC 2.5.8 (AA) sets the minimum target
  // size at 24×24 CSS px, and these markers are real targets: they carry a click
  // handler, `keyboard: true`, and role="button" + aria-label (MEH-765). The SC's
  // spacing exception (a 24px circle around the target must not intersect a
  // neighbour's) fails **by definition** in exactly the dense/spiderfied stacks
  // this ticket exists to declutter, so it cannot rescue a smaller pin here.
  // Israeli accessibility compliance (IS 5568) treats this as a legal
  // requirement, not a preference. This shipped briefly at 22px in PR #2203 and
  // was corrected to 24 the same day.
  const size = 24;
  const { color: categoryColor, icon: GlyphIcon } = styleForProducer(producer);
  const borderWidth = active ? 3 : 2;
  // Preserved: dashed border still carries `approximate` on the secondary pin —
  // only the halo shrinks (MEH-1569), so the precision signal survives at 24px.
  const borderStyle = approximate ? "dashed" : "solid";
  // MEH-953: a white ring outside the coloured one, as on the primary pin.
  const activeRing = active ? ",0 0 0 6px rgba(46,104,83,0.22)" : "";
  const hoverRing = hovered && !active ? ",0 0 0 5px rgba(46,104,83,0.18)" : "";
  // MEH-1569: a small halo, matching createCategoryMarker above.
  const approxRing = approximate ? ",0 0 0 5px rgba(46,104,83,0.2)" : "";
  const boxShadow = `0 0 0 2px ${COLOR.surface}${activeRing}${hoverRing}${approxRing},${PIN_SHADOW}`;
  const glyph = categoryGlyphSvg(GlyphIcon, {
    color: categoryColor,
    weight: "regular",
    // MEH-1569: 14 → 12 → 13. Dropped to 12 for the 22px circle in PR #2203,
    // then back up to 13 when the circle returned to 24px (see the size constant
    // above) — the glyph keeps its breathing room inside the border, which eats
    // 4px of the diameter.
    size: 13,
  });
  const disc = discHtml({ size, color: categoryColor, glyph, hollow: true, lineWidth: borderWidth, lineStyle: borderStyle, shadow: boxShadow });
  const html = `
    <div style="position:relative;width:${size}px;height:${size}px;">
      ${disc}
      ${offerMarkHtml(offerKey, { size: 16, glyph: 9, offset: 6 })}
    </div>`;
  return pinIcon(html, { size, className: `${markerWrapClass(active)} mehamakor-marker-secondary` });
}

// MEH-1568: a cluster whose leaves ALL belong to one business is not a "1" —
// it is that business shown N times. The old badge rendered the unique-business
// count (correct semantics, MEH-1412) which read as a bug on a 9-pickup cluster:
// a green circle saying "1". This renders the business's own category marker
// (same visual language as createCategoryMarker: 36px circle, category colour +
// glyph from styleForProducer, the same white and primary rings) with a small count dot
// carrying the MARKER count, so "9 points of one business" is legible at a
// glance. No photo — a cluster is a group of places, not the business identity
// portrait, and the glyph fallback is already the no-photo language (MEH-936).
// Inline hex is the same divIcon raw-HTML exception documented above
// createCategoryMarker; #2e6853 = primary, #fff = surface. The count dot's
// physical `right`/`top` are raw CSS inside a Leaflet divIcon (not Tailwind
// logical props) — same exception as createCategoryMarker's verified badge.
function createSingleBusinessClusterIcon(producer, markerCount) {
  const size = 36;
  const { color: categoryColor, icon: GlyphIcon } = styleForProducer(producer);
  const html = `
    <div style="position:relative;width:${size}px;height:${size}px;">
      <div style="
        width:${size}px;height:${size}px;border-radius:50%;overflow:hidden;
        box-shadow:0 0 0 2.5px ${COLOR.surface},0 0 0 4px ${COLOR.primary},${PIN_SHADOW};
        display:flex;align-items:center;justify-content:center;
        background:${categoryColor};
      ">${categoryGlyphSvg(GlyphIcon)}</div>
      <div style="
        position:absolute;top:-4px;right:-4px;
        min-width:18px;height:18px;padding:0 4px;box-sizing:border-box;
        border-radius:9px;background:${COLOR.primary};border:2px solid #fff;
        display:flex;align-items:center;justify-content:center;
        font-family:'DM Sans',sans-serif;font-size:11px;font-weight:600;
        line-height:1;color:#fff;pointer-events:none;
      ">${markerCount}</div>
    </div>`;
  return pinIcon(html, {
    size,
    // Keeps `mehamakor-cluster` so globals.css:276 (transparent background) and
    // the marker-presence specs (15-map-markers.spec.ts:28) still match; the
    // modifier lets 24-producer-locations.spec.ts scope the unique-business
    // badge invariant to MULTI-business clusters only.
    className: "mehamakor-cluster mehamakor-cluster-single",
  });
}

// MEH-1412: pick the marker style for a single producer_location row.
// branch → the primary category pin; pickup / market_stand → the secondary
// outline. (MEH-1938 chunk 5a: there is no synthesised fallback row any more.)
// precision flows through to both so an approximate point anchors softly.
function createLocationIcon(producer, location, state = {}) {
  const kind = location?.kind;
  const opts = { ...state, approximate: location?.precision === "approximate" };
  return kind === "pickup" || kind === "market_stand"
    ? createSecondaryMarker(producer, opts)
    : createCategoryMarker(producer, opts);
}

// MEH-1611: the [lat, lng] pairs of a producer's markers, Zod-checked.
// Rule 19 — every coordinate crossing into a Leaflet call is validated first,
// so one NaN row can never poison the bounds the camera is fitted to (it is
// dropped instead, and a business whose rows are ALL invalid yields [], which
// focusProducer treats as "no camera move").
function usablePoints(markers = []) {
  return markers
    .map(({ marker }) => {
      const latlng = marker?.getLatLng?.();
      const check = CoordSchema.safeParse({ lat: latlng?.lat, lng: latlng?.lng });
      return check.success ? [check.data.lat, check.data.lng] : null;
    })
    .filter(Boolean);
}

export default function MapComponent({
  producers = [],
  onProducerClick,
  onProducerHover,
  onBoundsChange,
  onMapMove,
  onMapCanvasClick,
  registerApi,
  // Caller-owned ref that receives the live Leaflet map instance. Used by
  // MapClient to call getBounds() directly without going through the API
  // abstraction. Both desktop + mobile MapComponents set this; the VISIBLE
  // one wins because the hidden container produces degenerate bounds (detected
  // in MapClient before use).
  // No default value (MEH-4467): `= null` hid from the compiler that this is
  // a ref the caller owns, so the effect's write read as a props mutation.
  mapRef: parentMapRef,
  // MEH-3054 (option ה׳, Sapir 13/11): one pin per business (mapPinPoints).
  // true → every business's pickup / market_stand points are drawn too; /map
  // passes the «איסוף עצמי» chip. The SELECTED business's points are drawn
  // either way (showSelectedExtras below). Replaces MEH-1412's
  // showSecondaryLayer, whose toggle left on 13/11 (MEH-3045).
  showAllPickupPoints = false,
  // MEH-1611: id of the business the user has selected, or null. Drives the
  // focus-on-select demote (see markerWrapClass above).
  //
  // DECLARATIVE ON PURPOSE — do NOT re-plumb this as imperative api calls.
  // Selection is cleared in EIGHT places (useMapFilters.js:158,173,199,224,257
  // on every filter change · useMapSync.js:186 canvas click · MapClient.jsx:584
  // card close), so an imperative "clearFocus()" would have to be threaded
  // through all of them and would silently rot the moment a ninth appears —
  // the two-parallel-mechanisms smell (.claude/rules/workflow.md §Smell #1).
  // React state is already the single owner of "who is selected"; this prop
  // just mirrors it onto the map.
  focusedProducerId = null,
  // MEH-3824: the offer switches that are on (lib/map-offer-marks). A matching
  // business's pin carries the first one's mark; [] → no marks.
  offerMarks = [],
}) {
  const t = useTranslations("map.component");
  const mapNameRef = useLatestRef(useTranslations("nav")("map"));
  const localeRef = useLatestRef(useLocale());
  const containerRef = useRef(null); // DOM node for L.map()
  const mapInstanceRef = useRef(null);
  const clusterGroupRef = useRef(null);
  const markersRef = useRef(new Map()); // producer.id → { marker, producer }
  const pinLabelsRef = useRef(null); // MEH-3066: { refresh, remove }
  const hoveredIdRef = useRef(null);
  const activeIdRef = useRef(null);
  // MEH-3824: read at icon-build time, like activeIdRef, so a rebuild after a
  // refetch carries the marks without a new dependency on the marker effect.
  const offerMarksRef = useRef(offerMarks);
  // Synced in an effect, not during render (react-hooks/refs). It is declared
  // before the marker effects below, and effects run in declaration order, so
  // every rebuild or refresh reads the current switches.
  useEffect(() => {
    offerMarksRef.current = offerMarks;
  });
  // MAP_IMPROVEMENTS bug #13 — reuse a single marker for "my location"
  // instead of stacking a fresh circleMarker on every click.
  const myLocationMarkerRef = useRef(null);
  // MAP_IMPROVEMENTS #11 — remember whether we've auto-fit yet so we
  // only do it on the first non-empty batch of producers.
  const hasFitBoundsRef = useRef(false);
  // Programmatic-move guard: when we call flyTo/fitBounds ourselves the
  // resulting `moveend` should NOT mark the map as "user-moved" and
  // should NOT pop the "search this area" button.
  const programmaticMoveRef = useRef(false);
  // MEH-3153: true only while our own invalidateSize() runs. A container that
  // settles after init (Safari's toolbar, a late flex/grid pass) makes Leaflet
  // re-centre and fire a synchronous moveend that nobody asked for. Measured on
  // WebKit (iPhone 390x664): a fresh /map visit wrote map_view_state from
  // invalidateSize twice before any touch, and the same moveend reached
  // onMapMove, i.e. «חפשו באזור זה».
  const layoutMoveRef = useRef(false);

  // Keep latest callbacks in refs so we don't re-init the map whenever
  // the parent passes new arrow functions. MEH-4467: synced after commit in a
  // layout effect (useLatestRef), before any Leaflet handler or effect reads
  // them, instead of a write during render.
  const onBoundsChangeRef = useLatestRef(onBoundsChange);
  const onProducerClickRef = useLatestRef(onProducerClick);
  const onProducerHoverRef = useLatestRef(onProducerHover);
  const onMapMoveRef = useLatestRef(onMapMove);
  const onMapCanvasClickRef = useLatestRef(onMapCanvasClick);

  // Refresh a single marker's icon based on active/hover state
  const refreshMarkerIcon = (id) => {
    const entry = markersRef.current.get(id);
    if (!entry) return;
    // MEH-1412: a producer now owns N markers (one per location) — refresh the
    // active/hover state on ALL of them so highlighting a card lights
    // every one of that business's pins.
    const state = {
      active: activeIdRef.current === id,
      hovered: hoveredIdRef.current === id,
      offerKey: offerMarkFor(entry.producer, offerMarksRef.current), // MEH-3824
    };
    entry.markers.forEach(({ marker, location }) => {
      marker.setIcon(createLocationIcon(entry.producer, location, state));
    });
  };
  // MEH-3824: a switch turned on or off re-draws every pin's mark at once. The
  // list is compared by its keys, so a new array with the same switches (every
  // render of the parent) does nothing.
  const offerMarksKey = offerMarks.join(",");
  useEffect(() => {
    markersRef.current.forEach((_, id) => refreshMarkerIcon(id));
  }, [offerMarksKey]);

  // MEH-3054 (option ה׳): the selected business's points that mapPinPoints()
  // left out of the default one-pin view — its pickup / market_stand rows.
  // Drawn when it is selected, taken away when it is not, so ten businesses
  // with five pickup points each draw ten pins until one is chosen.
  //
  // DO NOT add these to the cluster group (fresh review, MEH-3054): its
  // addLayers/removeLayers unspiderfy an open spider (markercluster-src.js
  // :227, :372) and can merge the pin just clicked with a nearby new point
  // into a cluster badge, removing the element under the finger. They go on
  // their own plain layer on the map instead, so selection still never
  // touches the cluster group (MEH-1611).
  // Nothing to add while showAllPickupPoints already draws every point; read
  // through a ref because focusProducer's API closure is from the mount render.
  const selectedExtrasRef = useRef([]);
  const extrasLayerRef = useRef(null);
  const showAllPickupPointsRef = useLatestRef(showAllPickupPoints);
  const showSelectedExtras = (id) => {
    const old = selectedExtrasRef.current;
    if (old.length > 0) {
      extrasLayerRef.current?.clearLayers();
      for (const e of old) {
        const entry = markersRef.current.get(e.producerId);
        if (entry) entry.markers = entry.markers.filter((m) => m.marker !== e.marker);
      }
      selectedExtrasRef.current = [];
    }
    const map = mapInstanceRef.current;
    if (!id || !map || showAllPickupPointsRef.current) return;
    const entry = markersRef.current.get(id);
    if (!entry) return;
    const drawn = new Set(entry.markers.map((m) => m.location));
    const extras = [];
    for (const { location } of producerPoints(entry.producer)) {
      if (drawn.has(location)) continue;
      const marker = buildMarker(entry.producer, location);
      if (marker) extras.push({ marker, location, producerId: id });
    }
    if (extras.length === 0) return;
    if (!extrasLayerRef.current) extrasLayerRef.current = L.layerGroup().addTo(map);
    for (const { marker } of extras) extrasLayerRef.current.addLayer(marker);
    entry.markers.push(...extras.map(({ marker, location }) => ({ marker, location })));
    selectedExtrasRef.current = extras;
  };

  // MEH-1611: the ONLY writer of the focus state. Both entry points (the
  // `focusedProducerId` prop effect and the imperative focusProducer API) route
  // through here, so the container class and the icons can never disagree about
  // who is selected. Returns nothing; camera work stays with the caller.
  // `id = null` rather than `id ?? null` inside: a default parameter already
  // covers the undefined case (the prop's own default), and an explicit null
  // is the target value anyway.
  const applyFocus = (id = null) => {
    if (activeIdRef.current === id) return;
    const prev = activeIdRef.current;
    activeIdRef.current = id;
    // MEH-3054: draw the newly selected business's other points (and take the
    // previous one's away) BEFORE the icon refresh, so they get the focus flag.
    showSelectedExtras(id);
    if (prev) refreshMarkerIcon(prev);
    if (id) refreshMarkerIcon(id);
    pinLabelsRef.current?.refresh(); // MEH-3066: the selected name places first
    // MEH-1663: demote the surroundings ONLY when the selected business actually
    // owns a pin. The class fades every marker that is not tagged focused
    // (globals.css:359), so selecting a business with zero markers would grey the
    // whole map and highlight nothing — a worse read than no demote at all.
    // Unreachable until MEH-1663: handleCardClick used to refuse any producer with
    // NULL lat/lng, which is exactly the zero-marker population. Now that selection
    // is (correctly) no longer gated on coordinates, a delivery-only business with
    // NO location row at all — served by the non-geo /producers list, which applies
    // no pinnable filter (producer_listing.py:138, require_physical is geo-only and
    // defaults False) — reaches this line. It selects and navigates; it just must
    // not pretend to have a point on the map.
    const hasPins = id !== null && (markersRef.current.get(id)?.markers?.length ?? 0) > 0;
    containerRef.current?.classList.toggle(MAP_FOCUSED_CLASS, hasPins);
  };

  // Build one marker for a single location row of producer `p`, or null when
  // the row has no usable coordinates. MEH-3054: lifted out of the marker
  // effect so the selected business's extra points (showSelectedExtras) are
  // built exactly like every other pin.
  const buildMarker = (p, loc) => {
    const markerLabel = p.name || t("marker_singular");
    // docs/archive/MAP_IMPROVEMENTS.md #10 — defensive null checks: skip a
    // location without usable coordinates (never render a NaN marker).
    const lat = loc?.lat;
    const lng = loc?.lng;
    if (
      typeof lat !== "number" ||
      typeof lng !== "number" ||
      isNaN(lat) ||
      isNaN(lng)
    )
      return null;

    const marker = placePin([lat, lng], {
      icon: createLocationIcon(p, loc, {
        // MEH-1611: was hardcoded `false`. A refetch that rebuilds every
        // marker ("חפשי באזור זה", a layer toggle, a filter change) happens
        // while a business can still be selected — hardcoding false dropped
        // the selected business's own focus flag, so the CSS demote then
        // faded it along with everything else.
        active: activeIdRef.current === p.id,
        hovered: hoveredIdRef.current === p.id,
        offerKey: offerMarkFor(p, offerMarksRef.current), // MEH-3824
      }),
      // MEH-30 #8: no Leaflet tooltip/popup — marker click opens the bottom
      // sheet in MapClient (onProducerClickRef). ALL of a producer's markers
      // open the SAME producer card. Hover syncs card highlight, not a tooltip.
      //
      // MEH-1619: `alt: markerLabel` used to sit here and did nothing. Leaflet
      // applies alt ONLY to an <img> icon (leaflet-src.js:7907-7909); these are
      // divIcons, so it rendered a DIV with no alt attribute (measured). The
      // accessible name comes from `title` (applied to any element, :7903) plus
      // the role="button" + aria-label set in the `add` handler below (MEH-765).
      title: markerLabel,
      // Effective, not decorative — measured tabindex="0" on the rendered pin.
      keyboard: true,
    });
    // MEH-1412: tag the marker with its business id so the cluster badge can
    // dedupe by producer (unique-business count, not marker count).
    marker.producerId = p.id;
    // MEH-1568: the producer itself, so a single-business cluster can render
    // that business's category marker (colour + glyph) rather than a "1".
    marker.producer = p;
    // MEH-3066: the name rides only the business's own pin — a pickup /
    // market point never repeats it (MEH-3054 context). CSS shows it from
    // PIN_LABEL_MIN_ZOOM; installPinLabels hides the ones that collide.
    if (isPrimaryLocation(loc)) bindPinLabel(marker, markerLabel, p.id);

    // MEH-765: keyboard a11y — the divIcon has no native `alt`, so set
    // role + accessible name on each marker's element via the `add` event
    // (fires each time it renders out of a cluster). Idempotent.
    marker.on("add", () => {
      const el = marker.getElement();
      if (el) {
        el.setAttribute("role", "button");
        el.setAttribute("aria-label", markerLabel);
      }
    });

    // MEH-1412: pass the clicked LOCATION alongside the producer so the
    // selected-card can show the point's label (business name + label).
    // ALL of a producer's markers still open the SAME producer card.
    marker.on("click", () => onProducerClickRef.current?.(p, loc));
    openOnKeys(marker, () => onProducerClickRef.current?.(p, loc));
    marker.on("mouseover", () => onProducerHoverRef.current?.(p.id));
    marker.on("mouseout", () => onProducerHoverRef.current?.(null));

    return marker;
  };

  // Expose imperative API via a callback prop
  useEffect(() => {
    if (!registerApi) return;
    const api = {
      focusProducer: (producerId) => {
        const entry = markersRef.current.get(producerId);
        if (!entry || !entry.markers?.length || !mapInstanceRef.current) return;
        applyFocus(producerId);
        // MEH-1611: a business with several points must be FRAMED, not flown to.
        const points = usablePoints(entry.markers);
        if (points.length === 0) return;

        // Suppress the "search this area" banner on our own camera moves — both
        // branches below are programmatic (moveend fires once for either).
        programmaticMoveRef.current = true;
        if (points.length >= 2) {
          mapInstanceRef.current.fitBounds(points, {
            padding: [FIT_PADDING_PX, FIT_PADDING_PX],
            // Without a cap, a business whose points sit metres apart would fit
            // to street level and lose all surrounding context.
            maxZoom: FIT_MAX_ZOOM,
            ...(prefersReducedMotion() && { animate: false }),
          });
          return;
        }
        // Single usable point → the existing flyTo, unchanged.
        mapInstanceRef.current.flyTo(points[0], 14, { duration: 1.2, animate: !prefersReducedMotion() });
      },
      setHoveredProducer: (producerId) => {
        const prev = hoveredIdRef.current;
        if (prev === producerId) return;
        hoveredIdRef.current = producerId;
        if (prev) refreshMarkerIcon(prev);
        if (producerId) refreshMarkerIcon(producerId);
      },
      // MEH-30 #1 — "near me" was an absolute overlay button inside this
      // component. Button now lives in MapClient (inline with the city
      // search) and calls this imperative method on success. Geolocation
      // + the "my location" marker stay here because they operate on
      // the internal `mapInstanceRef` and `myLocationMarkerRef`.
      // MEH-970: optional onSuccess({lat,lng}) lets the caller (MapClient)
      // run the empty-near-me guard against the loaded producer set after the
      // map has flown to the user. Backwards-compatible — existing one-arg
      // callers are unaffected. Geolocation + marker logic stay here.
      goToMyLocation: async (onPermissionDenied, onSuccess) => {
        if (!mapInstanceRef.current || !canLocate()) return;
        // MEH-1230: getDeviceFix keeps the fix, so the /map "מרחק" sort unlocks
        // and card distance labels render live.
        const fix = await getDeviceFix();
        if ("error" in fix) {
          // PERMISSION_DENIED → hand off to MapClient so it can open the
          // city-search fallback (LocationModal) instead of a dead-end toast on
          // a map that looks empty. Other failures keep the toast.
          if (fix.error === "denied") onPermissionDenied?.();
          else showToast.error(t(fix.error === "invalid" ? "geo_invalid" : "geo_failure"));
          return;
        }
        // MEH-4821: with «reduce motion» on, the map jumps instead of flying.
        // The fix also adds the «מרחק מהמיקום שלכם» row, which pushes the map
        // down on a phone. Both in one frame read as one jump of the whole
        // screen (layout shift 0.905, flows/87), so the row is painted first.
        const animate = !prefersReducedMotion();
        if (!animate) await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
        if (!mapInstanceRef.current) return;
        /** @type {[number, number]} */
        const latlng = [fix.lat, fix.lng];
        programmaticMoveRef.current = true;
        mapInstanceRef.current.flyTo(latlng, 13, { duration: 1.2, animate });
        if (myLocationMarkerRef.current) {
          myLocationMarkerRef.current.setLatLng(latlng);
        } else {
          myLocationMarkerRef.current = L.circleMarker(latlng, {
            radius: 8,
            color: COLOR.primary,
            fillColor: COLOR.primary,
            fillOpacity: 0.85,
            weight: 2,
            interactive: true,
            // MEH-3066: a name label never covers the "you are here" dot.
            className: "mehamakor-my-location",
          }).addTo(mapInstanceRef.current);
        }
        onSuccess?.({ lat: fix.lat, lng: fix.lng });
      },
      getMap: () => mapInstanceRef.current,
      // MEH-2843: MapClient's pan that lifts a tapped marker clear of the
      // phone sheet is our move too — flag it so its moveend never raises
      // «חפשו באזור זה». A zero offset has nothing to move (Leaflet would
      // still fire a bare moveend), so it is skipped.
      panBy: (offset, options) => {
        if (!mapInstanceRef.current || (!offset[0] && !offset[1])) return;
        programmaticMoveRef.current = true;
        mapInstanceRef.current.panBy(offset, options);
      },
      // Used by MapClient.registerMapApi to skip hidden (0×0) containers
      // so the mobile map (display:none on desktop) never overwrites the
      // visible desktop map's API reference, and vice-versa on mobile.
      getContainer: () => containerRef.current,
    };
    registerApi(api);
    return () => registerApi(null);
    // refreshMarkerIcon reads only refs; intentionally fire-once on
    // mount so we don't tear down + re-register the parent's API.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire once per parent registration, refreshMarkerIcon reads only refs
  }, [registerApi]);

  // Initialize the map once
  useEffect(() => {
    if (!containerRef.current || mapInstanceRef.current) return;

    // Default view — MEH-932: fixed center on the Israel producer band
    // (MEH-953: [32.28, 35.02], the middle of the businesses) zoom 8, not Jerusalem [31.7683, 35.2137]. The Jerusalem
    // center pulled half the Mediterranean + Arabic-labelled neighbours into
    // frame on mobile; this recenters north-west onto the coastal/central
    // producer cluster. FIXED center/zoom only — the auto-fitBounds was
    // deliberately removed (see the producers effect below), so this setView
    // is the single source of the initial camera. Zoom 8 keeps the whole
    // producer band (incl. north/Golan) in-frame; tighter zoom 9 is an option
    // pending mobile preview QA (MEH-932 PR notes).
    //
    // MEH-1414: a camera the visitor left the map at (saved on her own
    // moveend below, sessionStorage, 30-min TTL) takes precedence, so
    // back-navigation from a producer page lands on the same spot instead of
    // the default (NN/g anti-pogo-sticking). Read INSIDE this effect — never
    // in render or a useState initializer (MEH-517 hydration lesson). With
    // nothing saved, or a stale entry, this is byte-for-byte the default
    // above. The restore is the very first setView, before the moveend
    // listener is attached, so it can neither fire "search this area" nor
    // count as a user move.
    const savedView = readMapViewState();
    /** @type {[number, number]} */
    // MEH-4443: the default is the market table's (Israel: [32.28, 35.02], zoom 8).
    const initialCenter = savedView ? [savedView.lat, savedView.lng] : MARKET.map.center;
    const initialZoom = savedView ? savedView.zoom : MARKET.map.zoom;
    mapInstanceRef.current = L.map(containerRef.current, { zoomControl: true }).setView(
      initialCenter,
      initialZoom,
    );
    // MEH-2843 (MEH-2776: one control per corner): the phone map's «?» key and
    // layers toggle sit at `end-4` in the mobile shell (MapPane) — physical
    // LEFT in rtl, where they sat on the zoom's «−». So the zoom moves to the
    // top-right corner, empty on the phone map, only for the instance inside
    // the mobile shell and only in rtl (in ltr the key is already on the right,
    // away from Leaflet's top-left default). Decided per instance from its own
    // shell, not from the viewport: both shells mount at once and a rotation
    // across 1024px shows the other one. Physical corners on purpose — map
    // controls are the documented geographic exception (rtl-ok).
    const host = containerRef.current;
    if (host?.closest?.('[data-map-shell="mobile"]') && host.closest("[dir]")?.getAttribute("dir") === "rtl") {
      mapInstanceRef.current.zoomControl?.setPosition?.("topright");
    }
    // Expose the initial center for E2E tests (05-map-navigation.spec.ts) —
    // the DEFAULT on a fresh visit, the RESTORED camera when one was saved.
    if (typeof window !== "undefined") window.__MAP_CENTER__ = initialCenter;
    // MEH-953: our own quiet tiles; OpenStreetMap's when ours do not load.
    addBasemap(L, mapInstanceRef.current, localeRef.current);
    nameMap(mapInstanceRef.current, mapNameRef.current);

    // MEH-58 Phase 1: cluster below zoom 11, green circle + white count.
    clusterGroupRef.current = L.markerClusterGroup({
      // MEH-1424: chunkedLoading must stay OFF now that markers arrive via
      // bulk addLayers(). Chunked mode makes addLayers ASYNC (it re-schedules
      // itself with setTimeout), and clearLayers() does NOT cancel the pending
      // continuation — a rapid refetch (search-this-area, layer toggle) could
      // re-add stale markers from the previous feed after the wipe. With the
      // flag off the same code path runs to completion synchronously, still
      // with a single _refreshClustersIcons() pass, preserving both the perf
      // win and the pre-bulk synchronous timing semantics. (The old true value
      // was dead anyway: singular addLayer never engaged chunking.)
      chunkedLoading: false,
      showCoverageOnHover: false,
      // MEH-1568: radius tightens once the user is zoomed into a town — 60px
      // over-clusters at street level, where the point of zooming in is to pull
      // neighbouring pins apart. markercluster accepts a zoom->radius function
      // (leaflet.markercluster-src.js:971-985).
      maxClusterRadius: (zoom) =>
        zoom >= CLUSTER_TIGHT_RADIUS_ZOOM ? CLUSTER_RADIUS_TIGHT : CLUSTER_RADIUS_WIDE,
      // MEH-1568: `disableClusteringAtZoom: 11` REMOVED — it was the map's dead
      // zone. It caps the group's internal _maxZoom at 10
      // (leaflet.markercluster-src.js:975-976), which switches clustering off
      // above zoom 11 AND makes the spiderfy path unreachable: _zoomOrSpiderfy
      // only spiderfies when a cluster survives down to _maxZoom
      // (leaflet.markercluster-src.js:868-888). Consequence: two markers at
      // identical coordinates stacked forever and the lower one was
      // permanently unclickable at EVERY zoom — certain once a business owns
      // several pickup points (MEH-1388). With the option gone, clustering runs
      // at every zoom and a cluster that cannot be split by zooming spiderfies
      // its leaves into a clickable ring instead.
      // spiderfyOnMaxZoom is left at its default `true`
      // (leaflet.markercluster-src.js:25) — verified in the installed 1.5.3,
      // not assumed; stated here so the dependency is explicit.
      iconCreateFunction: (cluster) => {
        // MEH-1412 (MEH-1388 chunk 3): the cluster badge counts UNIQUE
        // businesses, not markers — a 10-location producer contributes 1, not
        // 10. Each marker carries `producerId` (set in the marker loop); dedupe
        // the cluster's leaf markers by it. getAllChildMarkers() flattens nested
        // sub-clusters, so the count is correct at every zoom.
        const childMarkers = cluster.getAllChildMarkers();
        const uniqueBusinesses = new Set(childMarkers.map((m) => m.producerId));
        const count = uniqueBusinesses.size;
        // MEH-1568: one business, many points → its category marker + a point
        // count, instead of a green circle reading "1" (which looked like a
        // broken badge). `producer` is tagged onto every marker in the loop
        // below alongside producerId.
        if (count === 1 && childMarkers[0]?.producer) {
          return createSingleBusinessClusterIcon(
            childMarkers[0].producer,
            childMarkers.length,
          );
        }
        return pinIcon(`
            <div style="
              background:${COLOR.primary};color:#fff;border-radius:50%;
              width:40px;height:40px;display:flex;align-items:center;
              justify-content:center;font-family:'DM Sans',sans-serif;
              font-size:15px;font-weight:600;border:3px solid #fff;
              box-shadow:${PIN_SHADOW};
            ">${count}</div>`, { size: 40, className: "mehamakor-cluster" });
      },
    });
    // The plugin opens a group on Enter only; Space does what Enter does.
    openOnKeys(clusterGroupRef.current, (e) => {
      e.layer.fire("click", undefined, true);
      // The group it opens leaves the page, so the focus goes to the map, as on Enter.
      mapInstanceRef.current?.getContainer().focus();
    }, { event: "clusterkeydown", keys: [" "] });
    mapInstanceRef.current.addLayer(clusterGroupRef.current);
    // MEH-3066: re-place name labels when the view or the clusters change.
    pinLabelsRef.current = installPinLabels(mapInstanceRef.current, () => activeIdRef.current);
    const refreshPinLabels = () => pinLabelsRef.current?.refresh();
    const clusterGroupForLabels = clusterGroupRef.current;
    clusterGroupForLabels.on("animationend spiderfied unspiderfied", refreshPinLabels);

    const fireBounds = () => {
      if (!mapInstanceRef.current) return;
      const b = mapInstanceRef.current.getBounds();
      const bounds = {
        north: b.getNorth(),
        south: b.getSouth(),
        east: b.getEast(),
        west: b.getWest(),
      };
      onBoundsChangeRef.current?.(bounds);
    };

    // Fire once on mount so the grid below matches initial view
    mapInstanceRef.current.whenReady(fireBounds);

    mapInstanceRef.current.on("moveend", () => {
      fireBounds();
      // A resize re-centre keeps the same centre, so there is nothing new to
      // save and the visitor did not move the map (MEH-3153).
      if (layoutMoveRef.current) return;
      // docs/archive/MAP_IMPROVEMENTS.md #1 — notify parent that the user moved the
      // map so it can show "search this area". Suppress for our own
      // flyTo/fitBounds calls (initial fit, focusProducer, my-location).
      const programmatic = programmaticMoveRef.current;
      programmaticMoveRef.current = false;
      // MEH-2049: save the camera on EVERY move after init — including
      // focusProducer, a cluster zoom and the GPS flyTo. MEH-1414 saved only
      // user pans, so a visitor who picked a business from the list or a pin
      // and never dragged came back to the default view (Phase 0, staging,
      // Chromium + WebKit: 0 writes before leaving). The initial restore
      // setView runs before this listener exists, so it is still not saved.
      // Only a VISIBLE instance writes: the other shell's map lives in a
      // display:none box and must never speak for the camera on screen.
      const rect = containerRef.current?.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        const savedCenter = mapInstanceRef.current.getCenter();
        writeMapViewState({
          lat: savedCenter.lat,
          lng: savedCenter.lng,
          zoom: mapInstanceRef.current.getZoom(),
        });
      }
      // Saving and «חפשו באזור זה» are separate concerns: our own moves
      // (initial fit, focusProducer, my-location) still never raise the button.
      if (programmatic) return;
      onMapMoveRef.current?.();
    });

    mapInstanceRef.current.on("click", () => {
      onMapCanvasClickRef.current?.();
    });

    // MEH-4467: a pin reached with the keyboard is never left under the sheet.
    const box = mapInstanceRef.current.getContainer();
    /** @param {FocusEvent} e */
    const onFocusIn = (e) => {
      if (!mapInstanceRef.current) return;
      liftFocusedPin(mapInstanceRef.current, e.target, () => { programmaticMoveRef.current = true; });
    };
    box.addEventListener("focusin", onFocusIn);

    // MEH-30 follow-up: Leaflet reads the container height once on
    // `L.map()` init. If the parent was 0px at that exact moment (e.g.
    // sticky layout above hadn't stabilized, iOS Safari URL bar was
    // still shrinking the viewport, a parent used grid/flex that
    // resolved later), Leaflet happily renders the map at 0–60px and
    // never recomputes. Force a resize pass once the first frame
    // settles + on any subsequent container resize.
    const scheduleInvalidate = () => {
      if (!mapInstanceRef.current) return;
      requestAnimationFrame(() => {
        if (!mapInstanceRef.current) return;
        // Leaflet fires this moveend synchronously (debounceMoveend is off),
        // so the flag covers exactly the event invalidateSize causes.
        layoutMoveRef.current = true;
        try {
          mapInstanceRef.current.invalidateSize();
        } finally {
          layoutMoveRef.current = false;
        }
      });
    };
    scheduleInvalidate();
    let resizeObserver = null;
    if (typeof ResizeObserver !== "undefined" && containerRef.current) {
      resizeObserver = new ResizeObserver(scheduleInvalidate);
      resizeObserver.observe(containerRef.current);
    }
    // Expose the Leaflet instance to the caller-owned ref only when this
    // container is visible (non-zero size). On desktop the mobile map lives
    // inside a display:none element — let it win parentMapRef would give
    // MapClient a degenerate 0×0 Leaflet instance for getBounds() calls.
    const rect = containerRef.current?.getBoundingClientRect();
    if (parentMapRef && rect && (rect.width > 0 || rect.height > 0)) {
      parentMapRef.current = mapInstanceRef.current;
    }

    return () => {
      box.removeEventListener("focusin", onFocusIn);
      if (resizeObserver) resizeObserver.disconnect();
      clusterGroupForLabels.off("animationend spiderfied unspiderfied", refreshPinLabels);
      pinLabelsRef.current?.remove();
      pinLabelsRef.current = null;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        clusterGroupRef.current = null;
        extrasLayerRef.current = null; // removed with the map (MEH-3054)
        myLocationMarkerRef.current = null;
        hasFitBoundsRef.current = false;
      }
    };
    // Every dependency is a ref object with a fixed identity (useLatestRef's,
    // and the caller's useRef from useMapSync, or undefined when none is
    // passed), so the map is still built once.
  }, [localeRef, mapNameRef, onBoundsChangeRef, onMapCanvasClickRef, onMapMoveRef, parentMapRef]);

  // Re-render markers when producers change
  useEffect(() => {
    if (!mapInstanceRef.current || !clusterGroupRef.current) return;

    // Clear existing markers from the cluster layer
    clusterGroupRef.current.clearLayers();
    markersRef.current = new Map();
    // MEH-3054: the selected business's extra points are rebuilt below too.
    extrasLayerRef.current?.clearLayers();
    selectedExtrasRef.current = [];

    // Defensive: guard against null/empty producers (#10)
    if (!Array.isArray(producers) || producers.length === 0) return;

    // MEH-1424: collect every marker and hand the whole batch to
    // addLayers(bulk) ONCE after the loop, instead of addLayer per marker.
    // Each singular addLayer re-runs iconCreateFunction on every affected
    // cluster, and since MEH-1412 that function walks the cluster's whole
    // subtree (getAllChildMarkers) to dedupe businesses — per-marker adds
    // made the initial load O(N²): measured 663 icon builds / 96k marker
    // walks for a 345-marker feed (1.17M walks at 1,150 markers), vs 9
    // builds / ~2k walks with the bulk add, which runs ONE clustering pass
    // and one icon build per visible cluster. Bulk add stays synchronous —
    // see the chunkedLoading:false note on the group options above.
    const bulkMarkers = [];

    producers.forEach((p) => {
      if (!p || !p.id) return;

      // MEH-1412 (MEH-1388 chunk 3): fan a producer's physical presence points
      // (locations[], from chunk 2's serializer) into one marker each — branch
      // → the primary category pin, pickup/market_stand → the secondary outline
      // (createLocationIcon). MEH-1938 chunk 5a: the post-loop fallback that
      // pinned the producer's own lat/lng mirror when no row had usable coords
      // is GONE, on both sides (producerPoints() here, the backend COALESCE
      // there) — a business with no usable location row has no marker.

      const entryMarkers = [];
      const addMarker = (loc) => {
        const marker = buildMarker(p, loc);
        if (!marker) return false;
        bulkMarkers.push(marker); // MEH-1424: batched into one addLayers below
        entryMarkers.push({ marker, location: loc });
        return true;
      };

      // MEH-1412: render each usable location. MEH-3054: only the business's
      // pins (mapPinPoints — its branches, or its first point when it has
      // none); every pickup / market_stand point while showAllPickupPoints is
      // on. The selected business's other points are added by
      // showSelectedExtras, after this loop.
      // MEH-1670: the rules live in producerPoints(), so the /map viewport
      // filter derives points the same way instead of reading Producer.lat/lng
      // on its own (which dropped a delivery-only business from the list while
      // its pickup pin was on screen). MEH-1938 chunk 5a removed the module's
      // synthesised fallback row; this loop renders exactly what it returns.
      mapPinPoints(p, { expanded: showAllPickupPoints }).forEach(({ location }) =>
        addMarker(location),
      );

      if (entryMarkers.length === 0) return;
      markersRef.current.set(p.id, { markers: entryMarkers, producer: p });
    });

    // MEH-1424: single bulk add — one clustering pass + one icon build per
    // visible cluster (see the comment on bulkMarkers above).
    clusterGroupRef.current.addLayers(bulkMarkers);
    pinLabelsRef.current?.refresh(); // MEH-3066

    // MEH-3054: a rebuild while a business is selected (a refetch, the chip)
    // re-adds its extra points; applyFocus would not, as the id is unchanged.
    showSelectedExtras(activeIdRef.current);

    // MEH-58 QA: removed auto-fitBounds that overrode the initial center
    // (MEH-932: now [32.28, 35.02] zoom 8, the fixed producer-band view). The
    // fitBounds was centering on wherever the producers clustered (often
    // northern Israel when test data was sparse), making the map look
    // off-center on load.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the markers are rebuilt on new businesses or the pickup toggle only; the helpers read refs
  }, [producers, showAllPickupPoints]);

  // MEH-1611: mirror the selected business onto the map.
  //
  // Declared AFTER the marker effect on purpose: on the first commit the
  // markers must exist before we try to refresh their icons. Two writes total,
  // both O(1) in the number of markers on screen:
  //   1. the container class, which the CSS uses to demote everyone else;
  //   2. an icon refresh for the outgoing + incoming business only (≤ its own
  //      point count) so their focus flag / active ring flip.
  // Nothing is added to or removed from the cluster group. MEH-3054: the
  // selected business's pickup points go on their own layer (showSelectedExtras).
  useEffect(() => {
    applyFocus(focusedProducerId);
    // applyFocus is redefined every render; depending on it would re-run
    // this effect on every render for
    // no benefit (its own equality check already makes a repeat call a no-op).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- applyFocus is a new function each render and is a no-op on the same id
  }, [focusedProducerId]);

  return (
    <div ref={containerRef} className="w-full h-full min-h-[500px] rounded-lg" />
  );
}
