// @ts-check
/**
 * Module:   MiniMapLazy
 * Purpose:  The one way a page mounts MiniMap. Leaflet loads in the browser
 *           only (ssr: false), so until its chunk arrives this draws a
 *           placeholder of the map's exact box — the 300px frame and the same
 *           Waze / Google row — in the server HTML. The map then fills that
 *           box and nothing below it moves.
 * Touches:  Nothing — no fetch, no storage.
 * Does NOT: render the map (MiniMap.jsx) or decide where it goes (the page).
 * Related:  lib/mini-map-points.js (which box MiniMap will draw) ·
 *           components/NavigateButton.jsx (the button under the map) ·
 *           HomepageMiniMapLazy.jsx (the home page's own map, same idea).
 * History:  MEH-4452 — the business page's map mounted with no placeholder and
 *           pushed the fine print and footer down 368px after load (CLS 0.111
 *           on /golden-rescue, run 48082549889). Six pages had their own copy
 *           of the same dynamic import; all now come here. MEH-1853 had
 *           reverted a `loading:` box on the belief that it is not in the
 *           server HTML — in Next 16 it is: `ssr: false` renders `loading` as
 *           the Suspense fallback on the server
 *           (node_modules/next/dist/shared/lib/lazy-dynamic/loadable.js).
 */

"use client";

import { createContext, useContext } from "react";
import dynamic from "next/dynamic";
// MEH-3946: an add-on whose chunk fails to load renders nothing, not the error page.
import { optionalChunk } from "@/lib/optional-chunk";
import { MINI_MAP_HEIGHT, miniMapShell } from "@/lib/mini-map-points";
import NavigateButton from "@/components/NavigateButton";
import { SkeletonBlock } from "@/components/Skeleton";
import Box from "@/components/ui/Box";

/** @typedef {import("react").ComponentProps<typeof import("@/components/MiniMap").default>} MiniMapProps */

// next/dynamic gives `loading` no props of its own; the placeholder reads the
// map's props from here instead.
const PropsContext = /** @type {import("react").Context<MiniMapProps | null>} */ (createContext(null));

function MiniMapPlaceholder() {
  const props = useContext(PropsContext);
  const shell = props ? miniMapShell(props) : null;
  if (!shell) return null;
  return (
    <div data-testid="minimap-placeholder">
      <Box corner="card"
        className={`relative isolate overflow-hidden ${props?.compact ? "h-52 sm:h-[300px]" : ""}`}
        style={props?.compact ? undefined : { height: MINI_MAP_HEIGHT }}
      >
        <SkeletonBlock as="div" tone="brand" className="w-full h-full" />
      </Box>
    </div>
  );
}

const MiniMap = dynamic(optionalChunk(() => import("@/components/MiniMap"), "MiniMap"), {
  ssr: false,
  loading: MiniMapPlaceholder,
});

/**
 * `hold`: keep the box, do not load or draw the map yet. Leaflet reads its
 * size once when it starts, and inside a closed row that size is 0.
 * @param {MiniMapProps & { hold?: boolean }} props
 */
export default function MiniMapLazy({ hold = false, ...props }) {
  // «ניווט» is drawn here, outside the part that swaps when the map's code
  // arrives: a window opened from it stays open (MEH-4821).
  const navLinks = miniMapShell(props)?.navLinks;
  return (
    <PropsContext.Provider value={props}>
      {hold ? <MiniMapPlaceholder /> : <MiniMap {...props} showNavigation={false} />}
      <NavigateButton links={navLinks} testId="map-nav" className="mt-3 w-full sm:w-auto" />
    </PropsContext.Provider>
  );
}
