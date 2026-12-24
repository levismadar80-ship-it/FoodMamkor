// @ts-check
/**
 * Module:   soft-photo
 * Purpose:  A photo that is still on its way when it reaches the page appears
 *           with a short fade, not with a jump. Give `softPhoto` to an image
 *           as its `ref`.
 * Does NOT: hide anything in the server's HTML (without JavaScript the photo
 *           just shows), touch a photo that is already here (from the cache,
 *           on Back), or move anything under reduced motion. Not for the
 *           photo a page is measured by (priority / eager), and not for the
 *           business cards, which already sharpen over a blurred preview.
 * Related:  components/ui/ProductThumb.jsx, components/ImageWithFallback.jsx,
 *           lib/motion-layer.js
 * History:  Sapir 23/12/2026, thread «Improve site design by Emil's skill».
 */

import { canAnimate } from "@/lib/motion-layer";

const FADE_MS = 240;

/** @param {HTMLImageElement | null} img */
export function softPhoto(img) {
  // An image with an opacity of its own keeps it. One with a size already has
  // its first bytes, so part of it may be on the screen: hiding it would blink.
  if (!img || img.complete || img.naturalWidth > 0 || img.style.opacity || !canAnimate()) return;
  img.style.opacity = "0";
  const show = () => {
    img.style.opacity = "";
    // From nothing to whatever the page gives this image.
    img.animate([{ opacity: 0, offset: 0 }], { duration: FADE_MS, easing: "ease-out" });
  };
  img.addEventListener("load", show, { once: true });
  // A failed load has its own look, given by the component; never stay hidden.
  img.addEventListener("error", show, { once: true });
}
