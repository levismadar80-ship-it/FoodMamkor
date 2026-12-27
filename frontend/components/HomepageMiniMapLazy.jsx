// @ts-check
/**
 * Module:   HomepageMiniMapLazy
 * Purpose:  Fetch the homepage mini-map (Leaflet + its tiles) only when the
 *           visitor scrolls near it. Until then the SSR-able skeleton holds the
 *           exact same box, so nothing shifts.
 * Touches:  Nothing on its own — it decides WHEN the dynamic import runs.
 * Does NOT: Render the map (HomepageMiniMap.jsx) or its placeholder
 *           (HomepageMiniMapSkeleton.jsx).
 * Related:  app/[locale]/home/HomeClient.jsx (the only consumer).
 * History:  MEH-2850 option C (Sapir 09/11): the home page weighed over its
 *           Lighthouse budget; the mini-map sits below the fold on every
 *           viewport (MEH-2747), so Leaflet + tiles were bytes a first screen
 *           never shows.
 */

"use client";

import dynamic from "next/dynamic";
// MEH-3946: an add-on whose chunk fails to load renders nothing, not the error page.
import { optionalChunk } from "@/lib/optional-chunk";
import useNearViewport from "@/hooks/useNearViewport";
import HomepageMiniMapSkeleton from "@/components/HomepageMiniMapSkeleton";

// MEH-538 + MEH-604: SSR-disabled (Leaflet touches `window`); the skeleton is
// the `loading` state too, so the swap from placeholder to map is one box.
const HomepageMiniMap = dynamic(optionalChunk(() => import("@/components/HomepageMiniMap"), "HomepageMiniMap"), {
  ssr: false,
  loading: () => <HomepageMiniMapSkeleton />,
});

// Start loading this far before the map's box reaches the viewport — about
// one phone screen, so on a normal scroll the map is ready when it arrives.
export const MINIMAP_PRELOAD_MARGIN = "800px 0px";

export default function HomepageMiniMapLazy() {
  const [sectionRef, near] = useNearViewport(MINIMAP_PRELOAD_MARGIN);

  if (near) return <HomepageMiniMap />;
  return <HomepageMiniMapSkeleton sectionRef={sectionRef} />;
}
