// @ts-check
"use client";
/**
 * Module:   RemountWhenShown
 * Purpose:  MEH-3987 — a page that stays alive while another page is open
 *           (Next `cacheComponents`, React Activity) has its effects cleaned
 *           up when it is hidden and run again when it is shown, with its
 *           state kept. A library that destroys its instance in an effect
 *           cleanup but keeps a handle to it in state comes back broken:
 *           react-leaflet (4, and still 5 — MEH-1522 read `MapContainer.js`)
 *           removes the Leaflet map on cleanup and keeps the
 *           removed map in context, so on Back its layers threw «Map container
 *           is being reused by another instance» and the page showed the error
 *           screen. Children of this component are unmounted while the page
 *           is hidden and mounted fresh when it is shown.
 * Does NOT: keep anything of its children across a hide (that is the point);
 *           do not wrap a form or anything whose state she expects back.
 *           Nor end a Leaflet zoom animation: a map removed mid-zoom has a
 *           250 ms timer that reads its removed pane («e._leaflet_pos»), so a
 *           map inside moves itself with `animate: false` (MEH-4194).
 * Related:  the former home mini-map (HomepageMiniMap, removed in MEH-3080), components/MiniMap.jsx (the two
 *           react-leaflet maps), the Next guide «preserving UI state»
 *           (`useLayoutEffect` cleanup runs before the page is hidden).
 * History:  MEH-3987 (creation); MEH-1522 (react-leaflet 5 keeps the behaviour).
 */
import { useLayoutEffect, useState } from "react";

/**
 * @param {{ children: import("react").ReactNode, fallback?: import("react").ReactNode }} props
 * `fallback` is drawn for the one render before the children mount; give it
 * the children's size so nothing moves.
 */
export default function RemountWhenShown({ children, fallback = null }) {
  const [shown, setShown] = useState(false);
  // A layout effect: its cleanup runs before the page is hidden, so the
  // children are already gone when the page is shown again.
  useLayoutEffect(() => {
    setShown(true);
    return () => setShown(false);
  }, []);
  return shown ? children : fallback;
}
