// @ts-check
import { FLOATS } from "@/components/ui/floating-panel";
import { useLayoutEffect, useRef } from "react";

import MapProducerCard from "@/components/MapProducerCard";
import { pickedFrameStyle } from "@/lib/picked-frame";
import MapPickedCardPanel from "./MapPickedCardPanel";
import { surfaceLook } from "@/components/ui/surface-look";

// The gap between the card and the sheet's top edge, and what it adds to the
// edge the map controls ride (card height + this gap, on both sides).
const GAP_PX = 8;

/**
 * Module:   MobileSheetSelectedCard
 * Purpose:  The business picked on the phone map, as ONE card floating over the
 *           map just above the collapsed bottom sheet (Airbnb / Google Maps
 *           pattern: pin → one preview card → tap to profile). Renders the
 *           shared compact <MapProducerCard active/> and, under it, the same
 *           action panel for every pin (MapPickupPointPanel: nav + «לדף בית
 *           העסק»). MEH-4622: between the two, MapPickedCardExtras — open
 *           now, live offers, one WhatsApp / call button and the heart.
 * Does NOT: live inside the sheet. Until MEH-3119 it was pinned above the list
 *           in the sheet, so the picked business showed twice (pinned + its own
 *           row). MapClient mounts this only while the sheet is at PEEK; with
 *           the sheet open the list's own active row is the selection.
 *           Does not decide its own visibility, and holds no hero image /
 *           WhatsApp CTA / verified seal (MEH-1243 follow-up).
 * Related:  frontend/components/MapProducerCard.jsx (central — consumed as-is);
 *           frontend/app/[locale]/map/MapClient.jsx (call site + `onHeight`);
 *           frontend/components/MapBottomSheet.jsx (`--map-sheet-own-h`,
 *           `rideExtraPx`).
 * History:  MEH-1243 (extracted); MEH-1298 (scroll compensation, gone with the
 *           move out of the sheet); MEH-1412 (location label); MEH-3119 (floats
 *           over the map; X in its own row, off the photo); MEH-3417 (X back
 *           on the card, as a corner badge over the chevron column, no row); MEH-0000 (Escape
 *           dismisses it — the one gap an audit of the X found; the X itself
 *           was already a real 44x44 button with a Hebrew aria-label and a
 *           focus ring, measured in map-02.spec.ts:117).
 */
export default function MobileSheetSelectedCard({
  selectedProducer,
  selectedLocation,
  onClose,
  onHeight,
}) {
  const rootRef = useRef(null);

  // MEH-3119: tell the host how much room the card takes above the sheet, so
  // the controls that ride the sheet edge (near-me, the «?» key, the
  // attribution) lift clear of it. 0 on unmount.
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el || !onHeight) return undefined;
    // offsetHeight is 0 in the hidden desktop shell → report nothing there.
    const report = () => onHeight(el.offsetHeight ? Math.round(el.offsetHeight) + GAP_PX * 2 : 0);
    report();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(report) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      onHeight(0);
    };
  }, [onHeight, selectedProducer?.id]);

  if (!selectedProducer) return null;

  // The compact card is always `active` here, so a tap on it navigates to the
  // profile. Pin re-tap does NOT deselect (useMapSync.handleMarkerClick always
  // selects), so the X is the deselect affordance.
  //
  // MEH-3417: the X sits in the card's top-END corner (left in RTL), inside
  // the 44px chevron column: X on top, chevron centred below it. Never the
  // photo (START edge) and never the name (the column is its own 44px). Not
  // half-outside the card: the card is 12px from the screen edge, so a badge
  // centred on the corner would be cut off. MEH-3119 had moved it to a row of its own above
  // the card to get it off the photo; that row cost ~40px of map on every pick
  // and framed the card twice (Sapir 15/11). Painted circle 28px, hit area
  // 44px, centred on the same point.
  //
  // One card (Sapir 2/1/2027, «זה נראה אבל 3 חלקים שונים»): the wrapper draws
  // the frame and the tint around the business and its panel together.
  return (
    <div
      ref={rootRef}
      data-testid="map-selected-card"
      className="lg:hidden fixed inset-x-3 z-map-picked-card mx-auto max-w-md"
      style={{
        bottom: `calc(var(--map-sheet-own-h, 14vh) + ${GAP_PX}px)`,
        transitionProperty: "bottom",
        transitionDuration: "var(--map-sheet-anim, 0ms)",
        transitionTimingFunction: "cubic-bezier(0.32,0.72,0,1)",
      }}
    >
      {/* The card and the X's `end-0` both follow the page's direction, so the
          X never lands on the photo (Hebrew or /en). */}
      <div className={`${surfaceLook("cream", "row", "none")} relative ${FLOATS}`} style={pickedFrameStyle(selectedProducer)}>
        <MapProducerCard producer={selectedProducer} active framed={false} />
        {/* The same panel opens under the active row on a computer. */}
        <MapPickedCardPanel producer={selectedProducer} location={selectedLocation} onClose={onClose} />
      </div>
    </div>
  );
}
