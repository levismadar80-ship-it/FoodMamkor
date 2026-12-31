// @ts-check
"use client";

import { useTranslations } from "next-intl";
import { LocateMeIcon } from "@/lib/location-icons";
import FloatingShape, { FLOATING_ICON } from "@/components/ui/FloatingShadow";
import IconButton from "@/components/ui/IconButton";

/**
 * NearMePill — MEH-970 chunk 2-lite.
 *
 * Quiet, persistent "קרוב אליי" affordance for the gateless /map (mobile).
 * Pure presentational button — owns NO geolocation logic. onClick routes to
 * the EXISTING goToMyLocation imperative path in MapClient (single GPS logic
 * path); the empty-near-me guard lives there too.
 *
 * Does NOT: call navigator.geolocation, filter producers, or pan the map —
 * see MapClient.jsx (handleGoToMyLocation). Desktop has its own GPS circle in
 * MapPane.jsx; this pill is mounted inside the mobile (lg:hidden) shell AND
 * carries its own lg:hidden as a belt-and-suspenders gate so it can never
 * render on desktop alongside that circle even if re-mounted elsewhere.
 *
 * Z-index 1000 = controls tier (above bottom-sheet:600), below cookie:1100.
 * MEH-970 R2: anchored to `calc(var(--map-sheet-h) + 12px)` so it RIDES the
 * bottom sheet's live edge through drags and both snaps (Google-Maps pattern:
 * map controls track the sheet's visible height). MapBottomSheet publishes its
 * live height to `--map-sheet-h` (the --cookie-banner-h precedent, MEH-850); the
 * `14vh` fallback == PEEK so the first paint (before the var is set) still clears
 * the collapsed sheet. The prior fixed `bottom-[16vh]` cleared PEEK=14vh but the
 * sheet's HALF=45vh snap rose well past it, floating this pill OVER the cards'
 * WhatsApp button + "פרופיל מלא" (Sapir 12/07 QA, IMG_9351).
 * MEH-1194: circular icon button (Crosshair, 44×44) in the bottom-END corner
 * (`end-4`), matching the desktop GPS circle's token set (MapPane.jsx) and the
 * Google/Apple Maps "my location" convention — no wide text pill floating
 * mid-canvas. The bottom-END corner is free on /map because MEH-1180 pathname-
 * gated the chat FAB off this route, so the prior MEH-1135 START-corner
 * placement (chosen only to avoid the FAB) is no longer needed. RTL: `end-4`
 * logical prop only — mirrors correctly in /en.
 */
export default function NearMePill({ onClick }) {
  const t = useTranslations();
  return (
    <FloatingShape as={IconButton} position="absolute"
      onClick={onClick}
      data-testid="map-near-me-pill"
      data-replay-tap="" // a tap before React runs is kept (MEH-4467)
      label={t("map.near_me_pill.aria")}
      // MEH-970 R2: `bottom` rides the sheet edge (--map-sheet-h) and animates in
      // lockstep with the sheet via --map-sheet-anim (0ms drag / 300ms snap,
      // published by MapBottomSheet). The explicit transition-property list keeps
      // the hover background fade (replaces the Tailwind `transition` utility,
      // which did not cover `bottom`); fallbacks make it inert (0ms) before the
      // sheet mounts and publishes the vars.
      style={{
        // While the cookie banner is up the button stands above it: riding the closed
        // sheet alone put 17 of its 44px behind the banner (390x844, 29/12). With no
        // banner --map-banner-reserve is shorter than the closed sheet and never wins.
        bottom: "max(calc(var(--map-sheet-h, 14vh) + 12px), var(--map-banner-reserve, 0px))",
        transitionProperty: "bottom, background-color, transform",
        transitionDuration: "var(--map-sheet-anim, 0ms), 150ms, 200ms",
        transitionTimingFunction: "cubic-bezier(0.32,0.72,0,1), ease, ease",
      }}
      // MEH-1194: circular icon button in the map's bottom-END corner, Crosshair
      // glyph, no text label. On a phone it is the shared floating shape.
      // look as the desktop GPS circle (MapPane.jsx), Crosshair glyph, no text
      // label. The inline style block above animates background-color (alongside
      // `bottom`) and overrides the look's own transition.
      // MEH-3119: on a short screen (≤600px tall: old small phones, a phone on
      // its side) the picked-business card leaves no map strip for this
      // button to ride into, so it steps aside until the card is closed. The
      // mobile shell carries `group/mapshell` + `data-pick`.
      // MEH-4622: it also steps aside while «מה רואים במפה?» is open. Both are
      // map-controls (1000) and this one is later in the DOM, so it sat on top
      // of the panel's rows (Sapir 11/12, IMG_1380).
      className="group lg:hidden end-4 z-map-controls w-11 h-11 md:bg-background md:border md:border-border flex items-center justify-center text-primary max-md:text-fg-muted md:hover:bg-green-50 focus-visible:ring-2 focus-visible:ring-primary [@media(max-height:600px)]:group-data-[pick=on]/mapshell:hidden group-has-[[data-map-key-panel]]/mapshell:hidden"
    >
      <LocateMeIcon size={20} weight="bold" aria-hidden="true" className={FLOATING_ICON} />
    </FloatingShape>
  );
}
