// @ts-check
import { FLOATS } from "@/components/ui/floating-panel";
import { Fragment } from "react";
import { useTranslations } from "next-intl";
import { Leaf } from "@phosphor-icons/react";

import BusinessListHeading from "@/components/BusinessListHeading";
import MapProducerCard from "@/components/MapProducerCard";
import { pickedFrameStyle } from "@/lib/picked-frame";
import { ArrangementHeading } from "@/components/WhenFilter";
import { useSlowLoading } from "@/lib/slow-loading";
import { startsArrangement } from "@/lib/date-match";
import MapRescueRow from "./MapRescueRow"; // MEH-3824
import { SkeletonBlock } from "@/components/Skeleton";
import MapPickedCardPanel from "./MapPickedCardPanel";
import ListLoadError from "@/components/ui/ListLoadError";
import { surfaceLook } from "@/components/ui/surface-look";
import SectionHeading from "@/components/ui/SectionHeading";
import Pressable from "@/components/ui/Pressable";

/**
 * Vertical list of producer cards. Verbatim move of the `cardList`
 * JSX const from MapClient.jsx:667-706. Renders one
 * <MapProducerCard/> per visible producer, with hover + active
 * highlight rings driven by useMapSync state.
 *
 * The empty-state branch ("לא נמצאו עסקים") includes a "נקו את הסינון"
 * button that does a wider reset than useMapFilters.resetAllFilters
 * — it ALSO clears cityFilter (was MapClient.jsx:693-697 inline).
 * That wider-reset behavior is preserved by passing onResetAll as
 * a prop callback that the slim shell constructs from the same
 * five setter calls the source used inline.
 *
 * The ref callback at the producer-card wrapper registers into
 * useMapSync.cardRefs so handleMarkerClick can scrollIntoView by id.
 *
 * MEH-1010: cardRefs maps producer.id → Set of wrapper nodes, NOT a
 * single node. This list renders TWICE in MapClient.jsx (desktop
 * sidebar + mobile bottom sheet); a plain id→node Map let the mobile
 * instance (last mount) overwrite the desktop node, so on desktop
 * scrollIntoView targeted a display:none element and silently no-oped.
 * handleMarkerClick picks the VISIBLE node from the Set at click time
 * (same visible-instance discipline as useMapSync.registerMapApi).
 * React 18 callback refs get null on unmount without telling us which
 * node died, so removal happens by pruning disconnected nodes at both
 * registration and pick time instead.
 */
export default function MapCardList({
  visibleProducers,
  hoveredProducerId,
  activeProducerId,
  // MEH-4784: the pin she tapped (a branch, a pickup point), null for a pick
  // from the list. Belongs to the active row only.
  selectedLocation = null,
  // Off in the phone's sheet, where the picked card over the map carries the
  // same actions (Sapir 26/12). The desktop opens them under the active row.
  pickedPanel = true,
  cardRefs,
  onCardMouseEnter,
  onCardMouseLeave,
  onCardClick,
  // Clears the pick; the X and Escape live in MapPickedCardPanel.
  onClosePicked = null,
  onResetAll,
  // MEH-2425: the reset button only renders when a filter is actually on —
  // "clear filters" under an unfiltered empty area offers nothing to clear.
  filtered = false,
  // MEH-1671: while the first /producers fetch is in flight the list is
  // empty for a reason that is NOT "no results" — rendering the empty state
  // then is the desktop-sidebar flash this prop closes. The mobile sheet was
  // already guarded one level up (MapBottomSheet `loading`, MEH-1054); this
  // guard lives here so NO host can show "לא נמצאו" during load. Skeleton
  // only when loading AND empty: a refetch with stale rows keeps the rows
  // (no flash), and a genuine empty (loading resolved) still shows the pin.
  loading = false,
  // MEH-3198: the newest load failed. An empty list then means "could not
  // load", not "no results", so it gets its own state with «נסו שוב». With no
  // `onRetry` the host says it already (the phone's sheet) and nothing is drawn.
  loadError = false,
  onRetry = null,
}) {
  const t = useTranslations();
  const isFirstLoad = loading && visibleProducers.length === 0;
  const loaderRef = useSlowLoading(isFirstLoad); // MEH-4316
  if (isFirstLoad) {
    return (
      // REUSES: frontend/components/MapBottomSheet.jsx:25 SheetListSkeleton —
      // same geometry (h-20 bars), same role="status" + label recipe.
      <div ref={loaderRef} data-testid="sidebar-list-skeleton" role="status" aria-label={t("common.skeleton.loading_businesses")}>
        {[0, 1, 2, 3].map((i) => (
          <SkeletonBlock as="div" key={i} className="rounded-lg h-20 mb-3" aria-hidden="true" />
        ))}
      </div>
    );
  }
  if (loadError && visibleProducers.length === 0) {
    return onRetry && (
      <ListLoadError message={t("map.errors.load_failed")} onRetry={onRetry} testId="map-card-list-error" retryTestId="map-card-list-retry" />
    );
  }
  return (
    <>
    {/* Outside the spaced list: inside it, the first card would get a gap. */}
    {visibleProducers.length > 0 && <BusinessListHeading />}
    <div className="space-y-3">
      {visibleProducers.map((p, i) => (
        <Fragment key={p.id}>
        {startsArrangement(visibleProducers, i) && <ArrangementHeading />}
        <div
          id={`card-${p.id}`}
          ref={(el) => {
            if (!el) return; // unmount: pruned lazily (see docblock)
            const nodes = cardRefs.current.get(p.id) ?? new Set();
            nodes.add(el);
            for (const n of nodes) if (!n.isConnected) nodes.delete(n);
            cardRefs.current.set(p.id, nodes);
          }}
          onMouseEnter={() => onCardMouseEnter(p.id)}
          onMouseLeave={onCardMouseLeave}
          // MEH-1010: marker-hover highlights the card with a ring (two-way sync).
          // MEH-1243: the SELECTED (active) visual is now the card's own Pin-Echo
          // (category-color border + 6% tint, rendered inside MapProducerCard) —
          // the wrapper no longer paints its own active border/tint, which would
          // double up with the pin-echo. `active` is still passed to the card below.
          // The hover ring skips the active card for the same reason: a tap on a
          // phone leaves the card hovered, and it was framed twice.
          className={`${hoveredProducerId === p.id && activeProducerId !== p.id ? "ring-2 ring-primary rounded-lg" : ""} ${pickedPanel && activeProducerId === p.id ? `${surfaceLook("cream", "row", "none")} relative ${FLOATS}` : ""} transition`}
          // One frame around the picked card and its panel, as on the phone.
          style={pickedPanel && activeProducerId === p.id ? pickedFrameStyle(p) : undefined}
        >
          <MapProducerCard
            producer={p}
            active={activeProducerId === p.id}
            framed={!pickedPanel}
            onClick={onCardClick}
          />
          {/* The bag today (MEH-3824) is inside the panel; the phone's list
              keeps it alone, under the picked card. */}
          {activeProducerId === p.id && (pickedPanel
            ? <MapPickedCardPanel producer={p} location={selectedLocation} onClose={onClosePicked} />
            : <MapRescueRow producer={p} />)}
        </div>
        </Fragment>
      ))}
      {visibleProducers.length === 0 && (
        <div className="text-center py-12">
          <Leaf size={48} className="text-primary mx-auto mb-3" aria-hidden="true" />
          <SectionHeading size="tool" className="mb-2">{t("map.card_list.empty.heading")}</SectionHeading>
          <p className="text-fg-muted text-sm mb-3">{t("map.card_list.empty.body")}</p>
          {filtered && (
            <Pressable
              type="button"
              onClick={onResetAll}
              data-testid="map-card-list-reset"
              className="tap-area text-sm text-primary font-medium text-link"
            >
              {t("producers.title.all")}
            </Pressable>
          )}
        </div>
      )}
    </div>
    </>
  );
}
