// @ts-check
/**
 * Module:   use-photo-swipe
 * Purpose:  A sideways swipe on a photo shows the next or the previous one, in
 *           the direction of the page: on /he the next photo sits on the left,
 *           so a finger moving RIGHT pulls it in; on /en it mirrors.
 * Does NOT: page products (components/public/ProductSheet.jsx stops at the ends
 *           and ignores a mostly vertical move) or handle the arrow keys.
 * Related:  components/ImageGallery.jsx, components/Lightbox.jsx.
 * History:  MEH-2562 (direction, full screen only); MEH-4467 (one owner: the
 *           page's own copy kept the English direction on /he).
 */
import { useCallback, useRef } from "react";

const SWIPE_MIN_PX = 50;

/**
 * Spread the result on the element that takes the swipe.
 * @param {{ onNext: () => void, onPrev: () => void }} actions
 */
export default function usePhotoSwipe({ onNext, onPrev }) {
  const startX = useRef(/** @type {number | null} */ (null));
  const endX = useRef(/** @type {number | null} */ (null));

  const onTouchStart = useCallback((/** @type {import("react").TouchEvent} */ e) => {
    startX.current = e.touches[0].clientX;
    endX.current = null;
  }, []);

  const onTouchMove = useCallback((/** @type {import("react").TouchEvent} */ e) => {
    endX.current = e.touches[0].clientX;
  }, []);

  const onTouchEnd = useCallback(() => {
    if (startX.current === null || endX.current === null) return;
    const dx = endX.current - startX.current;
    startX.current = null;
    endX.current = null;
    if (Math.abs(dx) <= SWIPE_MIN_PX) return;
    const rtl = document.documentElement.dir !== "ltr";
    if (rtl ? dx > 0 : dx < 0) onNext();
    else onPrev();
  }, [onNext, onPrev]);

  return { onTouchStart, onTouchMove, onTouchEnd };
}
