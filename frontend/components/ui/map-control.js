// @ts-check
/**
 * Module:   map-control
 * Purpose:  A button that floats over a map: round with an icon, or a pill with
 *           a word. The big map, the small ones and the route share it.
 * Does NOT: place itself, or draw the phone's own floating shapes
 *           (ui/FloatingShadow.jsx).
 * Related:  app/[locale]/map/components/MapPane.jsx · components/MiniMap.jsx
 * History:  MEH-4821 (creation: six buttons, 32 to 44px, three greens).
 */
import { FLOATS } from "./floating-panel";
import { surfaceLook } from "./surface-look";

const PRESSED = "text-primary transition-colors hover:bg-green-50 focus-ring disabled:opacity-50";

export const MAP_ROUND = `grid size-touch place-items-center ${PRESSED} ${FLOATS} ${surfaceLook("floating", "round")}`;
export const MAP_PILL = `flex min-h-touch items-center gap-2 px-3 min-[360px]:px-5 py-2 text-sm font-medium ${PRESSED} ${FLOATS} ${surfaceLook("floating", "round")}`;
