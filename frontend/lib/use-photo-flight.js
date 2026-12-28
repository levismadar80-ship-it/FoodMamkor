// @ts-check
"use client";

/**
 * Module:   use-photo-flight
 * Purpose:  The photo of the business card a visitor taps moves into the photo
 *           at the top of the business page (one shared React <ViewTransition>
 *           name on both ends).
 * Touches:  nothing outside the card's own state.
 * Does NOT: animate Back. React applies a history step at once, so the list
 *           returns in its place without a movement (specs 58 and 73 own that).
 * Related:  components/ProducerCard.jsx (the start), components/ImageGallery.jsx
 *           (the end), app/globals.css «Card photo to business page»,
 *           e2e/flows/83-card-photo-to-page.spec.ts.
 */
import { useCallback, useLayoutEffect, useState } from "react";
import { prefersReducedMotion } from "@/lib/reduced-motion";

/** The class both ends carry; app/globals.css styles it. */
export const PHOTO_FLIGHT_CLASS = "business-photo";

/** @param {string | number} producerId */
export const photoFlightName = (producerId) => `business-photo-${producerId}`;

/** @type {((on: boolean) => void) | null} */
let releaseLast = null;
/** The photo file the tapped card was showing. @type {{ producerId: string | number, src: string } | null} */
let tappedPhoto = null;

/**
 * Where the gallery takes the photo over, read once as it mounts. The page can
 * stay mounted and be shown again later, so `box` depends on the screen alone
 * and not on how the visitor came. Neither value is in the server's HTML.
 *
 * box: on a desktop the large cell of the photo grid, else the whole gallery.
 * src: the card's own photo, already in the browser. It stands behind the
 *   large one until that arrives, or a slow network moves a photo into an
 *   empty box. Null when the page was not opened from a card.
 * @param {string | number | null} producerId
 * @returns {{ box: "cell" | "gallery", src: string | null }}
 */
export function photoLanding(producerId) {
  const src = tappedPhoto && tappedPhoto.producerId === producerId ? tappedPhoto.src : null;
  const wide = typeof window !== "undefined" && window.matchMedia?.("(min-width: 768px)").matches;
  return { box: wide ? "cell" : "gallery", src };
}

/**
 * Only the last card tapped holds the name: a business can stand in two
 * shelves of one page, and two elements with one name cancel the movement.
 * @param {string | number} producerId
 * @returns {{ name: string | undefined, onClickCapture: (event: import("react").MouseEvent) => void }}
 */
export function usePhotoFlight(producerId) {
  const [tapped, setTapped] = useState(false);
  // Next keeps the list mounted behind the page it opened. A name left on it
  // would move the photo again on the way back by a link.
  useLayoutEffect(() => () => setTapped(false), []);
  const onClickCapture = useCallback((/** @type {import("react").MouseEvent} */ event) => {
    // The heart and the badge pills are buttons: they open no page.
    if (/** @type {Element} */ (event.target).closest("button")) return;
    if (releaseLast !== setTapped) releaseLast?.(false);
    releaseLast = setTapped;
    const photo = /** @type {HTMLImageElement | null} */ (event.currentTarget.querySelector("[data-business-card-media] img:not([data-blur-preview])"));
    tappedPhoto = photo?.complete && photo.naturalWidth ? { producerId, src: photo.currentSrc } : null;
    setTapped(!prefersReducedMotion());
  }, [producerId]);
  return { name: tapped ? photoFlightName(producerId) : undefined, onClickCapture };
}
