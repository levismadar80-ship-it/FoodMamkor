// @ts-check
"use client";

/**
 * Module:   HomepageMiniMap
 * Purpose:  Lazy-loaded mini-map preview on the homepage — discovery
 *           prominence per MEH-538. Click anywhere → /map.
 * Touches:  GET /producers (lazy, shared with the grid's catalog snapshot —
 *           lib/use-catalog-snapshot.js, MEH-4088), Leaflet (lazy import
 *           via HomepageMiniMapLazy's `dynamic(..., { ssr: false })`, which
 *           runs only near the viewport — MEH-2850 C), OSM tile layer.
 * Does NOT: Cluster, my-location, hover, bounds tracking, search, filters,
 *           verified/premium badge decoration — those live in
 *           MapComponent.jsx (full /map page).
 * Related:  frontend/lib/map-categories.js:52 (styleForProducer — single
 *             source of truth for category color/icon),
 *           frontend/components/MiniMap.jsx (single-producer detail map
 *             — don't confuse the two; MiniMap takes lat/lng/name for
 *             one producer, this takes an array for the country preview).
 * History:  MEH-538 (creation, 2026-05-15); MEH-604 (2026-05-16 — moved
 *             above the fold; IntersectionObserver replaced with
 *             setTimeout(200) + chained requestIdleCallback; skeleton
 *             extracted to HomepageMiniMapSkeleton.jsx);
 *           MEH-856 (2026-06-18 — default view fitBounds to the business
 *             markers instead of a static Tel-Aviv frame).
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useRouter } from "@/i18n/navigation";
import { renderToStaticMarkup } from "react-dom/server";
import { MapContainer, TileLayer, Marker, Tooltip, useMap } from "react-leaflet";
import RemountWhenShown from "@/components/RemountWhenShown";
import { ArrowRight, MapTrifold } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
// MEH-3076: the category name follows the locale (category_names.<slug>).
import { categoryLabel } from "@/lib/category-label";
import L from "leaflet";
import "@/lib/leaflet-zoom-teardown";
import "leaflet/dist/leaflet.css";

import { fetchCatalogSnapshot } from "@/lib/use-catalog-snapshot";
import { stashHomeReturnPosition } from "@/lib/home-return-position";
import { styleForProducer } from "@/lib/category-registry";
import { primaryPoint } from "@/lib/producer-points";
import SectionHeading from "@/components/ui/SectionHeading";
import { SkeletonBlock } from "@/components/Skeleton";
import { MARKET } from "@/lib/site-region";

// MEH-538: Tel Aviv (population center) initial frame. MEH-856: this is now
// only the PRE-FIT initial/fallback — FitToBusinesses fitBounds()es to the real
// markers on load so the default view sits on the business base (density), not a
// fixed Tel-Aviv frame. (Chosen over /map's then-current Jerusalem center
// 31.7683,35.2137 as a neutral country-level fallback before the marker bounds
// are known. Historical note — MEH-939: /map's default has since moved to the
// MEH-932 producer band [32.4, 34.95]; this pre-fit fallback is independent of
// that change and stays [32.0853, 34.7818].)
/** @type {[number, number]} */
// MEH-4443: both from the market table (Israel: [32.0853, 34.7818], zoom 8).
const ISRAEL_CENTER = MARKET.map.homeCenter;
const ISRAEL_ZOOM = MARKET.map.zoom;

// MEH-856: fitBounds tuning — padding (px) around the marker cluster + a zoom
// cap so a single/few producers don't over-zoom to street level.
/** @type {[number, number]} */
const FIT_PADDING = [40, 40];
const FIT_MAX_ZOOM = 11;

// MEH-604: above-the-fold means IntersectionObserver fires immediately —
// not useful as a deferral mechanism. Replaced with setTimeout(200) +
// chained requestIdleCallback so Leaflet bundle evaluation lands OUT of
// the LCP measurement window AND outside of any long task.
const POST_FCP_DEFER_MS = 200;

// Build a minimal divIcon for the homepage preview. REUSES the category
// COLOR from styleForProducer (single source of truth) but skips the
// verified-badge / premium-ring / hover-state decorations that
// MapComponent.jsx::createCategoryMarker adds for the full /map page.
// Markers here are 24px (smaller than /map's 28px) since they're meant
// to suggest, not interact.
function createPreviewMarker(producer) {
  const { color, icon: IconComponent } = styleForProducer(producer);
  const iconSvg = renderToStaticMarkup(
    <IconComponent size={12} weight="fill" color="#ffffff" />,
  );
  const html = `
    <div style="
      width:24px;height:24px;border-radius:50%;
      background:${color};
      border:2px solid #fff;
      display:flex;align-items:center;justify-content:center;
      box-shadow:0 2px 6px rgba(0,0,0,0.18);
    ">${iconSvg}</div>`;
  return L.divIcon({
    html,
    className: "mehamakor-homepage-preview-marker",
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

// MEH-538 Q2: disable ONLY scroll wheel + touch pinch + double-click zoom.
// Keep dragging enabled (users can pan if curious) and keep click handlers
// alive (we use them for marker tooltip + canvas → /map navigation).
function DisableNonClickZoom() {
  const map = useMap();
  useEffect(() => {
    map.scrollWheelZoom.disable();
    map.touchZoom.disable();
    map.doubleClickZoom.disable();
  }, [map]);
  return null;
}

// Canvas-click → /map. Leaflet's `click` fires when the user clicks the
// map background (NOT on a marker — marker clicks are stopped on their
// own handler). Drag-then-release does NOT fire `click`, so this is safe
// alongside dragging.
function CanvasClickToFullMap({ onOpen }) {
  const map = useMap();
  useEffect(() => {
    map.on("click", onOpen);
    return () => {
      map.off("click", onOpen);
    };
  }, [map, onOpen]);
  return null;
}

// MEH-856: frame the initial view on the actual business base — fitBounds to the
// plottable markers with padding + a maxZoom cap so a single/few producers don't
// over-zoom. Overrides the static ISRAEL_CENTER/ZOOM (which stay as the pre-fit
// initial value). lat/lng are geographic — not directional, no RTL flip.
function FitToBusinesses({ points }) {
  const map = useMap();
  useEffect(() => {
    if (!points || points.length === 0) return;
    /** @type {[number, number][]} */
    const latlngs = points.map((p) => [p.lat, p.lng]);
    // MEH-4194: no animation — the map can be removed (Back, RemountWhenShown)
    // before Leaflet's 250 ms zoom-end timer runs, which then reads a removed pane.
    map.fitBounds(L.latLngBounds(latlngs), { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM, animate: false });
  }, [map, points]);
  return null;
}

function PreviewSkeleton() {
  const t = useTranslations("map.homepage_mini");
  return (
    <SkeletonBlock as="div" tone="brand" className="w-full h-full rounded-md flex flex-col items-center justify-center gap-3">
      <MapTrifold size={48} className="text-primary/30" />
      <p className="text-fg-muted text-sm">{t("loading")}</p>
    </SkeletonBlock>
  );
}

function PreviewEmpty() {
  const t = useTranslations("map.homepage_mini");
  return (
    <div className="w-full h-full rounded-md bg-green-50 flex flex-col items-center justify-center gap-2 px-4 text-center">
      <MapTrifold size={48} className="text-primary/40" />
      <p className="text-text text-sm">
        {t("pre_launch_hint")}
      </p>
    </div>
  );
}

export default function HomepageMiniMap() {
  const t = useTranslations("map.homepage_mini");
  const tRoot = useTranslations();
  const router = useRouter();
  const openFullMap = useCallback(() => {
    stashHomeReturnPosition("map");
    router.push("/map");
  }, [router]);
  const [shouldLoad, setShouldLoad] = useState(false);
  const [producers, setProducers] = useState(null); // null = not yet fetched

  // MEH-604: setTimeout(200) enforces the floor — Leaflet bundle eval does
  // NOT start before 200ms post-FCP. requestIdleCallback chained after the
  // timeout ensures the eval lands during browser idle time (off a long
  // task), keeping INP healthy. Fallback to direct setShouldLoad if rIC is
  // unavailable (Safari < 16). Rejected alternatives in the MEH-604 PR:
  // Option B (rIC with timeout:200) — pulls Leaflet back INTO the LCP
  // window. Option C (setTimeout only) — can land on a long task → bad INP.
  useEffect(() => {
    if (shouldLoad) return;
    const timer = setTimeout(() => {
      if (typeof requestIdleCallback === "function") {
        requestIdleCallback(() => setShouldLoad(true));
      } else {
        setShouldLoad(true);
      }
    }, POST_FCP_DEFER_MS);
    return () => clearTimeout(timer);
  }, [shouldLoad]);

  // Fetch on shouldLoad. MEH-4088: through the shared catalog snapshot
  // (lib/use-catalog-snapshot.js), the same unfiltered GET /producers the
  // home grid's chip gate already reads — one request, not two (Q3 of
  // MEH-604 had accepted the duplicate; it was 34 KB gzipped per home load).
  useEffect(() => {
    if (!shouldLoad) return;
    let cancelled = false;
    fetchCatalogSnapshot()
      .then(({ catalog }) => {
        if (!cancelled) setProducers(Array.isArray(catalog) ? catalog : []);
      })
      .catch(() => {
        if (!cancelled) setProducers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [shouldLoad]);

  // Q4: "plottable" = producer has a usable point. Empty state shows when
  // zero plottable markers (not when zero producers, since a producer
  // without coords contributes nothing to the map).
  // MEH-1938 chunk 3: read through producerPoints() instead of Producer.lat/lng
  // directly — a producer whose only coordinates live in a producer_locations
  // row (no Producer.lat/lng) used to be silently dropped from this preview.
  // One marker per producer (this is a density preview, not the full /map),
  // so lat/lng are overridden to the resolved point and every other producer
  // field passes through unchanged for the marker/tooltip below.
  //
  // STRICT (Sapir, 02/09): primaryPoint() — the `is_primary` row or nothing,
  // the same rule as the business page and as the backend's ProducerListOut
  // validator, so one business cannot appear here and carry null coordinates
  // in the API. There used to be `points.find(is_primary) ?? points[0]` here;
  // Producer.locations has no `order_by` (models.py:369), so that fell back to
  // arbitrary DB row order and could put a pickup on the homepage and call it
  // the business.
  //
  // It CALLS primaryPoint rather than re-deriving it. The predicate was
  // inlined here and that is two owners for one rule — the next edit to STRICT
  // would have had to find both. producerPoints.test.js pins the helper.
  // MEH-856: memoized so FitToBusinesses keys on a STABLE reference (changes
  // only when `producers` changes). Without this, the filtered array was a new
  // ref every render → the fitBounds effect re-fired and fought user pan.
  const plottable = useMemo(() => {
    if (!Array.isArray(producers)) return null;
    return producers
      .map((p) => {
        const pt = primaryPoint(p);
        return pt ? { ...p, lat: pt.lat, lng: pt.lng } : null;
      })
      .filter(Boolean);
  }, [producers]);

  return (
    <section
      aria-label={t("aria")}
      className="mt-6 mb-12 md:mt-12 md:mb-16 px-4 md:px-6"
      data-testid="home-minimap"
    >
      <div className="max-w-6xl mx-auto">
        <header className="mb-3 text-center">
          <SectionHeading>
            {t("dot_caption")}
          </SectionHeading>
          {/* MEH-2635: the «גלו בתי עסק לפי מיקום» subtitle is gone — it said
              the same thing as the heading above it in different words. */}
        </header>

        {/* isolate: Leaflet's panes carry z-index 400 to 700. Without a
            stacking context of their own the pins drew over the floating
            «מפה» button and took its tap (71-big-text-and-landscape F). */}
        <div className="isolate rounded-md overflow-hidden border border-border h-[320px] md:h-[420px] relative">
          {!shouldLoad || plottable === null ? (
            <PreviewSkeleton />
          ) : plottable.length === 0 ? (
            <PreviewEmpty />
          ) : (
            // MEH-3987: a fresh map each time the home page is shown again.
            <RemountWhenShown fallback={<PreviewSkeleton />}>
            <MapContainer
              center={ISRAEL_CENTER}
              zoom={ISRAEL_ZOOM}
              className="w-full h-full"
              zoomControl={false}
              attributionControl={true}
            >
              {/* MEH-3077: per-tile referrerPolicy — OSM 403s a tile with no Referer. */}
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                referrerPolicy="strict-origin-when-cross-origin"
              />
              <DisableNonClickZoom />
              <CanvasClickToFullMap onOpen={openFullMap} />
              <FitToBusinesses points={plottable} />
              {plottable.map((producer) => (
                <Marker
                  key={producer.id}
                  // lat/lng are geographic coordinates, NOT directional —
                  // they don't flip in RTL contexts (Leaflet API).
                  position={[producer.lat, producer.lng]}
                  icon={createPreviewMarker(producer)}
                  // MEH-916: accessible name for the role=button marker (axe
                  // aria-command-name) — Leaflet sets this as `title` on the
                  // .leaflet-marker-icon element; React escapes the value.
                  title={producer.name}
                  eventHandlers={{
                    // Marker click → open tooltip only; do NOT navigate to
                    // /map (canvas-click handler handles the background).
                    // Leaflet stops marker clicks from bubbling to the
                    // map's click handler, so we don't need explicit
                    // stopPropagation here.
                    click: (e) => e.target.openTooltip(),
                  }}
                >
                  <Tooltip direction="top" offset={[0, -8]} opacity={0.95}>
                    <div className="text-sm">
                      <div className="font-medium">{producer.name}</div>
                      {producer.categories?.[0]?.name && (
                        <div className="text-xs text-fg-muted">
                          {categoryLabel(tRoot, producer.categories[0])}
                        </div>
                      )}
                    </div>
                  </Tooltip>
                </Marker>
              ))}
            </MapContainer>
            </RemountWhenShown>
          )}
        </div>

        <div className="mt-3 text-center">
          <Link
            href="/map"
            className="tap-area inline-flex items-center gap-1 text-primary hover:text-primary-dark text-sm font-medium"
            onNavigate={event => { event.preventDefault(); openFullMap(); }}
          >
            {t("open_full")}
            {/* MEH-877: bidi-correct CTA arrow (Footer MEH-867 pattern) —
                forward in both locales: ArrowRight in LTR/en, rtl:rotate-180
                flips it leftward in he. */}
            <ArrowRight size={16} weight="bold" aria-hidden="true" className="rtl:rotate-180" />
          </Link>
        </div>
      </div>
    </section>
  );
}
