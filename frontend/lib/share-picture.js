// @ts-check
/**
 * Module:   share-picture
 * Purpose:  Hands a ready canvas to the person: as a downloaded JPEG, or through
 *           the phone's share sheet (Instagram, WhatsApp) with its caption.
 *           Where files cannot be shared, sharing downloads the picture.
 * Does NOT: build the file (lib/canvas-image.js), draw the picture or write the caption (the caller does), or own
 *           navigator.share (lib/share-link.js).
 * Related:  components/producer/FeedPostCanvas.jsx · components/StoryCardCanvas.jsx
 */
import { canvasBlob, downloadCanvas } from "@/lib/canvas-image";
import { shareFile } from "@/lib/share-link";

const QUALITY = 0.92;

/** @param {HTMLCanvasElement | null} canvas @param {string} name the file's name, without its ending */
export function downloadPicture(canvas, name) {
  if (canvas) downloadCanvas(canvas, { filename: `${name}.jpg`, quality: QUALITY });
}

/** @param {HTMLCanvasElement | null} canvas @param {{ name: string, text: string }} o */
export async function sharePicture(canvas, { name, text }) {
  if (!canvas) return;
  const blob = await canvasBlob(canvas, QUALITY);
  const file = blob ? new File([blob], `${name}.jpg`, { type: blob.type || "image/jpeg" }) : null;
  const outcome = file ? await shareFile({ file, text }) : "unavailable";
  if (outcome === "unavailable") downloadPicture(canvas, name);
}
