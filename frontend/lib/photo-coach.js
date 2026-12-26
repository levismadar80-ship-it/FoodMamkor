// @ts-check
/**
 * Module:   photo-coach
 * Purpose:  Look at a photo an owner picked, before it is uploaded, and say
 *           what is wrong with it (screenshot bars, weak light, small,
 *           blurred), and make a gently better copy: bars cut off, light
 *           evened over the WHOLE picture, slight sharpening.
 * Touches:  pixels in the browser only. No network, no cost, nothing saved.
 * Does NOT: change the food. No generated pixels, no background swap, no local
 *           retouching (the rule in MEH-4817). No colour correction either: a
 *           grey-world test called a real olive grove under a blue sky «too
 *           blue» (measured on live photos, 25/12). Never decides for the owner:
 *           PhotoCoachDialog shows both and she picks.
 * Related:  components/dashboard/PhotoCoachDialog.jsx (the window) ·
 *           lib/photo-coach-browser.js (File ↔ pixels) ·
 *           lib/prepare-upload.js (the size shrink every upload still gets).
 * History:  MEH-4817 (creation, 25/12/2026).
 *
 * @typedef {{ data: Uint8ClampedArray, width: number, height: number }} Pixels
 * @typedef {{ x: number, y: number, w: number, h: number }} Box
 * @typedef {"bars" | "light" | "blurry" | "small"} PhotoIssue
 * @typedef {{ issues: PhotoIssue[], bars: Box | null, curve: Uint8ClampedArray,
 *   sharpness: number }} PhotoReport
 */

/** Google Business Profile asks for 720 px; under it a photo looks soft on a phone. */
const MIN_SHORT_SIDE = 720;
/** Best tile's Laplacian variance, on a copy whose long side is 512. On the 20 live
 *  cover photos: 15 and up as they are, 4.7 and down once blurred (MEH-4817). */
const MIN_SHARPNESS = 8;
/** Offer the light fix only when it moves the average pixel by this much (of 1):
 *  below it the two pictures look the same on a phone. */
const MIN_LIGHT_CHANGE = 0.06;
/** A bar is drawn, not photographed: one colour, up to JPEG noise. A real wall or
 *  backdrop is lit unevenly and fails this. */
const FLAT_STD = 0.012;
const FLAT_GAP = 5;
/** …and it ends in a straight edge along (nearly) its whole length. */
const MIN_EDGE = 0.9;
/** Keep less than this of the picture and it was a product on a backdrop. */
const MIN_KEPT = 0.3;
const TILES = 4;

/** @param {number} r @param {number} g @param {number} b */
const luma = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/** @param {Pixels} img @returns {Float32Array} */
function toGray({ data, width, height }) {
  const gray = new Float32Array(width * height);
  for (let p = 0, i = 0; p < gray.length; p++, i += 4) {
    gray[p] = luma(data[i], data[i + 1], data[i + 2]);
  }
  return gray;
}

/**
 * One row or column: its mean colour and how much its brightness varies.
 * @param {Pixels} img @param {boolean} isRow @param {number} idx
 */
function lineStats({ data, width, height }, isRow, idx) {
  const n = isRow ? width : height;
  const sum = [0, 0, 0];
  let l1 = 0;
  let l2 = 0;
  for (let k = 0; k < n; k++) {
    const o = (isRow ? idx * width + k : k * width + idx) * 4;
    sum[0] += data[o];
    sum[1] += data[o + 1];
    sum[2] += data[o + 2];
    const l = luma(data[o], data[o + 1], data[o + 2]);
    l1 += l;
    l2 += l * l;
  }
  return { mean: sum.map((v) => v / n), std: Math.sqrt(Math.max(0, l2 / n - (l1 / n) ** 2)) };
}

/** @param {number[]} a @param {number[]} b */
const colourGap = (a, b) => Math.max(...a.map((v, c) => Math.abs(v - b[c])));

/**
 * How much of a row or column is NOT the bar's colour.
 * @param {Pixels} img @param {boolean} isRow @param {number} idx @param {number[]} colour
 */
function shareOff({ data, width, height }, isRow, idx, colour) {
  const n = isRow ? width : height;
  let off = 0;
  for (let k = 0; k < n; k++) {
    const o = (isRow ? idx * width + k : k * width + idx) * 4;
    if (colourGap([data[o], data[o + 1], data[o + 2]], colour) > 12) off++;
  }
  return off / n;
}

/**
 * How many lines from one edge are a single flat colour. A desktop screenshot
 * can end in a thin scrollbar, so the band may start up to 2% in.
 * @param {Pixels} img @param {boolean} isRow @param {boolean} fromEnd
 */
function edgeBand(img, isRow, fromEnd) {
  const size = isRow ? img.height : img.width;
  /** @param {number} k */
  const at = (k) => lineStats(img, isRow, fromEnd ? size - 1 - k : k);
  for (let off = 0; off <= size * 0.02; off++) {
    const ref = at(off);
    let k = off;
    while (k < size * 0.45) {
      const line = at(k);
      if (line.std > FLAT_STD || colourGap(line.mean, ref.mean) > FLAT_GAP) break;
      k++;
    }
    // Two lines past the bar: the first one is half bar once the photo is shrunk.
    const inside = Math.min(size - 1, k + 2);
    if (k - off >= size * 0.03 && shareOff(img, isRow, fromEnd ? size - 1 - inside : inside, ref.mean) >= MIN_EDGE) {
      return { lines: k, colour: ref.mean };
    }
  }
  return { lines: 0, colour: [0, 0, 0] };
}

/**
 * The picture inside screenshot bars, or null. Bars come in pairs of one
 * colour; a plain wall or table on ONE side is part of the photo and stays.
 * So does a product on a plain backdrop: there all four sides are flat.
 * @param {Pixels} img
 * @returns {Box | null}
 */
function findBars(img) {
  /** @param {boolean} isRow */
  const pair = (isRow) => {
    const a = edgeBand(img, isRow, false);
    const b = edgeBand(img, isRow, true);
    return a.lines && b.lines && colourGap(a.colour, b.colour) < 24 ? [a.lines, b.lines] : null;
  };
  const rows = pair(true);
  const cols = pair(false);
  if (!rows === !cols) return null;
  const [top, bottom] = rows ?? [0, 0];
  const [left, right] = cols ?? [0, 0];
  const box = { x: left, y: top, w: img.width - left - right, h: img.height - top - bottom };
  return box.w * box.h < MIN_KEPT * img.width * img.height ? null : box;
}

/**
 * Sharpness of the sharpest tile: a jar in focus before a soft background is
 * a good photo, so the average over the picture would be the wrong number.
 * @param {Float32Array} g @param {number} w @param {number} h
 */
function bestTileSharpness(g, w, h) {
  let best = 0;
  for (let ty = 0; ty < TILES; ty++) {
    for (let tx = 0; tx < TILES; tx++) {
      let s1 = 0;
      let s2 = 0;
      let n = 0;
      const yEnd = Math.min(h - 1, Math.floor(((ty + 1) * h) / TILES));
      const xEnd = Math.min(w - 1, Math.floor(((tx + 1) * w) / TILES));
      for (let y = Math.max(1, Math.floor((ty * h) / TILES)); y < yEnd; y++) {
        for (let x = Math.max(1, Math.floor((tx * w) / TILES)); x < xEnd; x++) {
          const p = y * w + x;
          const v = 4 * g[p] - g[p - 1] - g[p + 1] - g[p - w] - g[p + w];
          s1 += v;
          s2 += v * v;
          n++;
        }
      }
      if (n) best = Math.max(best, s2 / n - (s1 / n) ** 2);
    }
  }
  return best * 1e4;
}

/** @param {Pixels} img @param {Box} box @returns {Pixels} */
function crop(img, box) {
  const data = new Uint8ClampedArray(box.w * box.h * 4);
  for (let y = 0; y < box.h; y++) {
    const from = ((y + box.y) * img.width + box.x) * 4;
    data.set(img.data.subarray(from, from + box.w * 4), y * box.w * 4);
  }
  return { data, width: box.w, height: box.h };
}

/**
 * Measure a small working copy of the photo. Light and colour are read inside
 * the bars, so black bars do not make a bright photo «dark».
 * @param {Pixels} work long side about 512
 * @param {{ width: number, height: number }} original the file's own size
 * @returns {PhotoReport}
 */
export function analyzePhoto(work, original) {
  const bars = findBars(work);
  const img = bars ? crop(work, bars) : work;
  const gray = toGray(img);
  const sorted = Float32Array.from(gray).sort();
  /** @param {number} p */
  const at = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  const curve = toneCurve(at(0.01), at(0.995), at(0.5));
  let change = 0;
  for (const l of gray) change += Math.abs(curve[Math.round(l * 255)] / 255 - l);
  const sharpness = bestTileSharpness(gray, img.width, img.height);
  const scale = original.width / work.width;
  const shortSide = Math.min(img.width, img.height) * scale;

  /** @type {PhotoIssue[]} */
  const issues = [];
  if (bars) issues.push("bars");
  if (change / gray.length >= MIN_LIGHT_CHANGE) issues.push("light");
  if (sharpness < MIN_SHARPNESS) issues.push("blurry");
  if (Math.round(shortSide) < MIN_SHORT_SIDE) issues.push("small");
  return { issues, bars, curve, sharpness };
}

/** What `enhancePhoto` can do something about. The rest needs a new photo. */
/** @param {PhotoReport} report */
export const canImprove = ({ issues }) => issues.includes("bars") || issues.includes("light");

/**
 * One brightness curve for the whole picture.
 * @param {number} black @param {number} white @param {number} median
 */
function toneCurve(black, white, median) {
  // Never stretch further than this: the food keeps its own colour.
  const lo = Math.min(black, 0.06);
  const hi = Math.max(white, 0.85);
  const mid = Math.max(0.05, (median - lo) / (hi - lo));
  const gamma = mid < 0.4 ? Math.max(0.65, Math.log(0.45) / Math.log(mid)) : 1;
  const curve = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) {
    curve[i] = 255 * Math.min(1, Math.max(0, (i / 255 - lo) / (hi - lo))) ** gamma;
  }
  return curve;
}

/** @param {Pixels} img slight unsharp mask, 3×3 */
function sharpen({ data, width, height }) {
  const src = new Uint8ClampedArray(data);
  const row = width * 4;
  for (let y = 1; y < height - 1; y++) {
    for (let i = y * row + 4; i < (y + 1) * row - 4; i++) {
      if ((i & 3) === 3) continue;
      const around = src[i - 4] + src[i + 4] + src[i - row] + src[i + row];
      data[i] = src[i] + 0.25 * (src[i] - around / 4);
    }
  }
}

/**
 * The better copy. `scale` is full-size px per working px (the bars were found
 * on the working copy).
 * @param {Pixels} full @param {PhotoReport} report @param {number} scale
 * @returns {Pixels}
 */
export function enhancePhoto(full, report, scale) {
  // Named one by one: ImageData keeps width / height on its prototype, so a spread drops them.
  /** @type {Pixels} */
  let out = { data: new Uint8ClampedArray(full.data), width: full.width, height: full.height };
  if (report.bars) {
    // One working px inwards, so no sliver of the bar is left at the edge.
    const { x, y, w, h } = report.bars;
    const inX = x ? 1 : 0;
    const inY = y ? 1 : 0;
    const left = Math.ceil((x + inX) * scale);
    const top = Math.ceil((y + inY) * scale);
    out = crop(full, {
      x: left,
      y: top,
      w: Math.min(full.width, Math.floor((x + w - inX) * scale)) - left,
      h: Math.min(full.height, Math.floor((y + h - inY) * scale)) - top,
    });
  }
  // Only bars to cut: the window says «cut the edges», so nothing else changes.
  if (!report.issues.includes("light")) return out;
  const { data } = out;
  for (let i = 0; i < data.length; i++) {
    if ((i & 3) !== 3) data[i] = report.curve[data[i]];
  }
  sharpen(out);
  return out;
}
