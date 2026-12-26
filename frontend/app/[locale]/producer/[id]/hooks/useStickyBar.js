// @ts-check
import { useEffect, useRef, useState } from "react";

import { watchInReach } from "@/lib/watch-in-reach";

/**
 * IntersectionObserver-driven mobile sticky bar visibility.
 *
 * Verbatim extraction from ProducerDetail.jsx:56 (inlineCTARef),
 * :58 (isBarVisible state), and :101-110 (the IO effect). The bar
 * shows when the card's button can no longer be pressed (it went
 * under the header or off the screen) and hides when it is back.
 * MEH-4821: it used to wait for the whole card to leave, about 190px
 * of scroll with no button anywhere.
 *
 * Render-order invariant: the consumer must attach `inlineCTARef`
 * to the DOM node that mounts in the SAME position as the
 * pre-refactor `<div ref={inlineCTARef} className="md:hidden mt-4">`
 * at ProducerDetail.jsx:428. Otherwise the IO observes a different
 * element and the bar fires at the wrong scroll position.
 */
/**
 * @param {{ producerId: string | null, buttonKey?: string | boolean }} options
 *   `buttonKey` changes when the card swaps its button for another one, so the
 *   bar watches the one on the page and not the one that was removed.
 */
export function useStickyBar({ producerId, buttonKey = "" }) {
  const inlineCTARef = useRef(null);
  const [isBarVisible, setIsBarVisible] = useState(false);

  useEffect(() => {
    const el = inlineCTARef.current;
    if (!el) return;
    return watchInReach(el, (inReach) => setIsBarVisible(!inReach));
  }, [producerId, buttonKey]);

  return { inlineCTARef, isBarVisible };
}
