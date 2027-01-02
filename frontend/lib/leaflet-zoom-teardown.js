// @ts-check
/**
 * Module:   leaflet-zoom-teardown
 * Purpose:  MEH-4300: a map removed in the middle of a zoom must not crash.
 *           Leaflet 1.9.4 ends a zoom animation from a 250 ms timer that
 *           `map.remove()` does not cancel. The timer then moves the removed
 *           map and throws «Cannot read properties of undefined (reading
 *           '_leaflet_pos')». Tapping «+» and closing the fullscreen map, or
 *           leaving the page, was enough. Leaflet's own first line in that
 *           timer is «not animating, stop», so ending the animation when the
 *           map fires its documented `unload` event is all it takes.
 *           The same with a flick: Leaflet starts the glide after a drag in
 *           the next frame, with `map.panBy`, and a page left in between
 *           threw «undefined is not an object (evaluating 'a.classList')»
 *           (Sentry JAVASCRIPT-NEXTJS-2T). A removed map has nowhere to pan.
 * Used by:  every file that builds a map imports it for its side effect
 *           (MiniMap, HomepageMiniMap, MapComponent);
 *           __tests__/leaflet-zoom-teardown.test.js fails on one that does not.
 * Does NOT: turn the zoom animation off. `_animatingZoom` is a private field;
 *           Leaflet has no public way to end a zoom that is under way
 *           (`map.stop()` ends pans and fly-tos only). Re-check on an upgrade.
 * History:  MEH-4194 fixed the maps' own moves with `animate: false`; the zoom
 *           buttons, a pinch and a double tap were left.
 */
import L from "leaflet";

// `?.`: component tests stand in for Leaflet with a mock that has no Map class.
L.Map?.addInitHook(
  /** @this {import("leaflet").Map & { _animatingZoom?: boolean }} */
  function endZoomOnUnload() {
    this.on("unload", () => {
      this._animatingZoom = false;
      this.panBy = () => this;
    });
  },
);
