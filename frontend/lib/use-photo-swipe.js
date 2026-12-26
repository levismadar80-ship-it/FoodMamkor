// @ts-check
/**
 * Module:   use-photo-swipe
 * Purpose:  A sideways swipe on a photo shows the next or the previous one, in
 *           the direction of the page: on /he the next photo sits on the left,
 *           so a finger moving RIGHT pulls it in; on /en it mirrors.
 * Does NOT: page products (components/public/ProductSheet.jsx stops at the
 *           ends) or handle the arrow keys.
 * Related:  components/ImageGallery.jsx, components/Lightbox.jsx.
 * History:  MEH-2562 (direction, full screen only); MEH-4467 (one owner: the
 *           page's own copy kept the English direction on /he; no swipe
 *           while the page is zoomed in).
 */
import { useCallback, useRef } from "react";

const SWIPE_MIN_PX = 50;

/**
 * Not a swipe: a second finger is a zoom, and on a page already zoomed in one
 * finger moves around the photo.
 * @param {import("react").TouchEvent} e
 */
export const isZoomTouch = (e) => e.touches.length > 1 || (window.visualViewport?.scale ?? 1) > 1.05;

/**
 * Spread the result on the element that takes the swipe.
 * @param {{ onNext: () => void, onPrev: () => void }} actions
 */
export default function usePhotoSwipe({ onNext, onPrev }) {
  const start = useRef(/** @type {{ x: number, y: number } | null} */ (null));
  const end = useRef(/** @type {{ x: number, y: number } | null} */ (null));

  const onTouchStart = useCallback((/** @type {import("react").TouchEvent} */ e) => {
    start.current = isZoomTouch(e) ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY };
    end.current = null;
  }, []);

  const onTouchMove = useCallback((/** @type {import("react").TouchEvent} */ e) => {
    end.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, []);

  const onTouchEnd = useCallback(() => {
    if (start.current === null || end.current === null) return;
    const dx = end.current.x - start.current.x;
    const dy = end.current.y - start.current.y;
    start.current = null;
    end.current = null;
    // Mostly up or down is a scroll of the page that drifted sideways.
    if (Math.abs(dx) <= SWIPE_MIN_PX || Math.abs(dx) <= Math.abs(dy)) return;
    const rtl = document.documentElement.dir !== "ltr";
    if (rtl ? dx > 0 : dx < 0) onNext();
    else onPrev();
  }, [onNext, onPrev]);

  return { onTouchStart, onTouchMove, onTouchEnd };
}
