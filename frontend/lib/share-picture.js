// @ts-check
/**
 * Module:   share-picture
 * Purpose:  Hands a ready canvas to the person: as a downloaded JPEG, or through
 *           the phone's share sheet (Instagram, WhatsApp) with its caption.
 *           Where files cannot be shared, sharing downloads the picture.
 * Does NOT: draw the picture or write the caption (the caller does), or own
 *           navigator.share (lib/share-link.js).
 * Related:  components/producer/FeedPostCanvas.jsx · components/StoryCardCanvas.jsx
 */
import { shareFile } from "@/lib/share-link";

const JPEG = "image/jpeg";
const QUALITY = 0.92;

/** @param {HTMLCanvasElement | null} canvas @param {string} name the file's name, without its ending */
export function downloadPicture(canvas, name) {
  if (!canvas) return;
  const link = document.createElement("a");
  link.download = `${name}.jpg`;
  link.href = canvas.toDataURL(JPEG, QUALITY);
  link.click();
}

/** @param {HTMLCanvasElement | null} canvas @param {{ name: string, text: string }} o */
export async function sharePicture(canvas, { name, text }) {
  if (!canvas) return;
  /** @type {Blob | null} */
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, JPEG, QUALITY));
  const file = blob ? new File([blob], `${name}.jpg`, { type: JPEG }) : null;
  const outcome = file ? await shareFile({ file, text }) : "unavailable";
  if (outcome === "unavailable") downloadPicture(canvas, name);
}
