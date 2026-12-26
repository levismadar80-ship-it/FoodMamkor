// @ts-check
/**
 * Module:   photo-rank-browser
 * Purpose:  Gallery URLs → pixels → photo-rank, for the main-photo suggestion.
 * Touches:  network (the R2 copy of each photo, as an <img>) and canvas only.
 * Does NOT: score a photo (photo-rank.js), show anything (CoverSuggestion),
 *           or change the gallery. A photo that does not load, or that the
 *           browser will not let a canvas read, is left out of the ranking;
 *           when the main photo itself is left out there is no suggestion.
 * Related:  lib/photo-coach-browser.js (the same decode, for picked files).
 * History:  MEH-4818 (creation, 25/12/2026; review: a score cache, a stop
 *           signal and a load timeout, so a phone does not fetch a gallery twice).
 */

import { rankOne, suggestCover } from "@/lib/photo-rank";
import { optimizeCloudinary } from "@/lib/cloudinary";

const WORK_EDGE = 512;
// The original-shape copy (R2 o/w1200), so the size check sees what was
// uploaded, not a card crop.
const SOURCE_WIDTH = 1200;
// A photo that has not loaded by then is left out, not waited for.
const LOAD_TIMEOUT_MS = 15000;
// One score per photo URL for the life of the tab: a move or a new upload
// re-ranks the gallery without downloading the photos already scored.
/** @type {Map<string, ReturnType<typeof rankOne> | null>} */
const scoreCache = new Map();

/** @param {string} src @returns {Promise<HTMLImageElement>} */
function loadGalleryPhoto(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // R2 and Cloudinary send `access-control-allow-origin: *`; without this
    // the canvas would be tainted and getImageData would throw.
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    const timer = setTimeout(() => {
      img.src = "";
      reject(new Error("load timed out"));
    }, LOAD_TIMEOUT_MS);
    img.addEventListener("load", () => {
      clearTimeout(timer);
      resolve(img);
    });
    img.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error("load failed"));
    });
    img.src = src;
  });
}

/** @param {HTMLImageElement} img */
function readWork(img) {
  const shrink = Math.min(1, WORK_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * shrink));
  const height = Math.max(1, Math.round(img.naturalHeight * shrink));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no 2d context");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

/** @param {string} url @returns {Promise<ReturnType<typeof rankOne> | null>} */
async function scoreUrl(url) {
  if (scoreCache.has(url)) return scoreCache.get(url) ?? null;
  let result = null;
  try {
    const img = await loadGalleryPhoto(optimizeCloudinary(url, { width: SOURCE_WIDTH }));
    const work = readWork(img);
    result = rankOne(work, { width: img.naturalWidth, height: img.naturalHeight });
  } catch {
    result = null;
  }
  scoreCache.set(url, result);
  return result;
}

/**
 * Scores the gallery one photo after the other (a phone tab does not decode
 * twenty photos at once) and returns photo-rank's suggestion in the
 * gallery's own indexes, or null when there is nothing to suggest.
 *
 * @param {string[]} urls
 * @param {AbortSignal} [signal] stops between photos (the gallery changed or the card closed)
 * @returns {Promise<{ suggest: number, flaw: string } | null>}
 */
export async function rankGallery(urls, signal) {
  if (urls.length < 2) return null;
  /** @type {number[]} */
  const kept = [];
  const scored = [];
  for (let i = 0; i < urls.length; i += 1) {
    if (signal?.aborted) return null;
    const result = await scoreUrl(urls[i]);
    if (result) {
      kept.push(i);
      scored.push(result);
    }
  }
  // The main photo has to be among the scored, or «better than today» means nothing.
  if (kept[0] !== 0) return null;
  const { suggest, flaw } = suggestCover(scored);
  if (suggest == null || !flaw) return null;
  return { suggest: kept[suggest], flaw };
}
