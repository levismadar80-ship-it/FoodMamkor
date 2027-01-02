// @ts-check
/**
 * Module:   canvas-image
 * Purpose:  Hand an image drawn on a canvas (the owner's review card, story
 *           card, ready-made post) to the person: on a phone the share sheet
 *           with the file, where iPhone offers «שמירת תמונה» and Instagram;
 *           elsewhere, or when the sheet is not there, a download.
 * Does NOT: draw, or share a link: lib/share-link.js owns navigator.share and
 *           the link sheet; this only builds the file and picks the way out.
 * Related:  components/ReviewCardCanvas.jsx, components/StoryCardCanvas.jsx,
 *           components/producer/FeedPostCanvas.jsx.
 * History:  MEH-4821 (31/12 sweep): on an iPhone the review and story cards
 *           only downloaded, into Files, with no way to Photos or a story.
 */

import { shareFile } from "@/lib/share-link";

const JPEG = "image/jpeg";
const DEFAULT_QUALITY = 0.9;

/**
 * The picture as a file, made in the same tick as the tap. Safari opens the share
 * sheet only shortly after a tap, so there is no `toBlob` to wait for here.
 * @param {HTMLCanvasElement} canvas
 * @param {{ filename: string, quality?: number }} opts
 */
export function canvasFile(canvas, { filename, quality = DEFAULT_QUALITY }) {
  const binary = atob(canvas.toDataURL(JPEG, quality).split(",")[1]);
  return new File([Uint8Array.from(binary, (char) => char.charCodeAt(0))], filename, { type: JPEG });
}

/** @param {HTMLCanvasElement} canvas @param {{ filename: string, quality?: number }} opts */
export function downloadCanvas(canvas, { filename, quality = DEFAULT_QUALITY }) {
  const link = document.createElement("a");
  link.download = filename;
  link.href = canvas.toDataURL(JPEG, quality);
  link.click();
}

// A computer with a mouse keeps the download: a share sheet there is a detour
// (the admin table saves story cards in a row).
const onTouchScreen = () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(pointer: coarse)").matches);

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ filename: string, quality?: number }} opts
 * @returns {Promise<"shared"|"cancelled"|"downloaded">}
 */
export async function saveCanvasImage(canvas, { filename, quality = DEFAULT_QUALITY }) {
  if (onTouchScreen()) {
    const outcome = await shareFile({ file: canvasFile(canvas, { filename, quality }) });
    if (outcome !== "unavailable") return outcome;
  }
  downloadCanvas(canvas, { filename, quality });
  return "downloaded";
}
