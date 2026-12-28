// @ts-check
/**
 * Module:   photo-coach-browser
 * Purpose:  File → pixels → photo-coach → File, for the photos an owner picks.
 * Touches:  canvas only.
 * Does NOT: judge a photo (photo-coach.js) or show anything (PhotoCoachDialog).
 *           A file the browser cannot decode (HEIC on a computer), a GIF and any
 *           failure come back unchecked, and upload as they always did.
 * Related:  lib/prepare-upload.js (same decode, and its size limit)
 * History:  MEH-4817 (creation, 25/12/2026).
 *
 * @typedef {{ file: File, improved: File | null, issues: import("./photo-coach").PhotoIssue[] }} CheckedPhoto
 */

import { analyzePhoto, canImprove, enhancePhoto } from "@/lib/photo-coach";
import { fitWithin } from "@/lib/prepare-upload";

const WORK_EDGE = 512;
const CHECKED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** iOS counts canvas memory until it is collected, and past its limit draws
 *  blank instead of throwing. @param {HTMLCanvasElement} canvas */
function release(canvas) {
  canvas.width = 0;
  canvas.height = 0;
}

/** @param {CanvasImageSource} bitmap @param {number} width @param {number} height */
export function readPixels(bitmap, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no 2d context");
  // JPEG has no alpha: a transparent PNG gets a white ground, not black.
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height);
  release(canvas);
  return pixels;
}

/** @param {import("./photo-coach").Pixels} pixels @param {string} name @returns {Promise<File | null>} */
async function toJpeg({ data, width, height }, name) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const image = ctx.createImageData(width, height);
  image.data.set(data);
  ctx.putImageData(image, 0, 0);
  /** @type {Blob | null} */
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  release(canvas);
  const base = name.replace(/\.[^.]+$/, "") || "image";
  return blob && new File([blob], `${base}.jpg`, { type: "image/jpeg" });
}

/** @param {File} file @returns {Promise<CheckedPhoto>} */
async function checkPhoto(file) {
  const unchecked = { file, improved: null, issues: [] };
  if (!CHECKED_TYPES.has(file.type) || typeof createImageBitmap !== "function") return unchecked;
  /** @type {ImageBitmap | undefined} */
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const shrink = Math.min(1, WORK_EDGE / Math.max(bitmap.width, bitmap.height));
    const work = readPixels(
      bitmap,
      Math.max(1, Math.round(bitmap.width * shrink)),
      Math.max(1, Math.round(bitmap.height * shrink)),
    );
    const report = analyzePhoto(work, bitmap);
    if (!canImprove(report)) return { file, improved: null, issues: report.issues };
    const size = fitWithin(bitmap.width, bitmap.height);
    const full = readPixels(bitmap, size.width, size.height);
    const better = enhancePhoto(full, report, size.width / work.width);
    const improved = await toJpeg(better, file.name);
    return improved ? { file, improved, issues: report.issues } : unchecked;
  } catch {
    return unchecked;
  } finally {
    bitmap?.close?.();
  }
}

/**
 * One after the other: several 12 MP photos decoded at once can kill a phone tab.
 * @param {File[]} files
 * @returns {Promise<CheckedPhoto[]>}
 */
export async function checkPhotos(files) {
  const checked = [];
  for (const file of files) {
    checked.push(await checkPhoto(file));
    // Let the page paint and answer taps between two photos.
    await new Promise((resolve) => setTimeout(resolve));
  }
  return checked;
}
