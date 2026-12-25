// @ts-check
/**
 * Module:   photo-rank
 * Purpose:  Scores each of a business's photos as a cover (0–100, with the
 *           reasons) and suggests which should come first, only when today's
 *           first photo has a real flaw and another is clearly better.
 * Touches:  nothing: ImageData in the browser, no network, no cost.
 * Does NOT: reorder a saved gallery (the owner decides, MEH-4818), fix a photo
 *           (photo-coach.js `enhance`, MEH-4817), or crop around faces
 *           (backend image_mirror.py, MEH-4813).
 * Related:  lib/photo-coach.js (`analyzePhoto`: the bars) · lib/cloudinary.js IMAGE_RATIOS.card.
 * History:  MEH-4818 (creation; thresholds set on 107 live photos, 25/12).
 *
 * Adds to photo-coach what matters for a cover: colour (Hasler & Süsstrunk
 * 2003 colourfulness), graphic (a flyer, logo or menu is a few flat colours),
 * subject sharpness per tile (a close-up with a soft background is not blur),
 * and how much of the photo the 4:3 centre-cropped card keeps.
 */

import { analyzePhoto } from "./photo-coach";

/** Card crop on every surface (IMAGE_RATIOS.card in cloudinary.js). */
const CARD_RATIO = 4 / 3;
/** Points the best photo must beat the current cover by before we suggest it. */
const SUGGEST_MARGIN = 15;
/** The suggested photo must be good in its own right, not just less bad. */
const SUGGEST_MIN_SCORE = 80;
/**
 * Today's cover must have a real flaw of at least this many points. The crop
 * alone never triggers a suggestion: a portrait of the owner loses its top on
 * the card, but it is often the best cover, and the card crop is MEH-4813's.
 */
const FLAW_MIN_POINTS = 10;
const NOT_A_FLAW = new Set(["crop", "flat"]);
const GRID = 4;
const FLAT_SHIFT = 3; // 32 levels a channel: a printed flat colour stays in one bin, a photographed one spreads
const FLAT_TOP = 8;
const MIN_INKED = 0.05;

/** Share of the photo a centred crop to `ratio` keeps (1 = all of it). */
export function cropKeep(width, height, ratio = CARD_RATIO) {
  if (!width || !height) return 1;
  const r = width / height;
  return r > ratio ? ratio / r : r / ratio;
}

/**
 * Colourfulness (Hasler & Süsstrunk) and the share of pixels that sit in the
 * eight most common flat colours. `img` is the small working copy.
 * The flat share leaves out the backdrop (the one most common colour): a jar
 * shot on white or on black is a photo, while a logo or an ad is flat in its
 * own colours too (MEH-4818 review).
 */
export function coverSignals(img) {
  const { data: d, width: w, height: h } = img;
  let n = 0, srg = 0, syb = 0, srg2 = 0, syb2 = 0;
  const bins = new Map();
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const rg = r - g, yb = 0.5 * (r + g) - b;
    srg += rg; syb += yb; srg2 += rg * rg; syb2 += yb * yb; n++;
    const key = ((r >> FLAT_SHIFT) << 10) | ((g >> FLAT_SHIFT) << 5) | (b >> FLAT_SHIFT);
    bins.set(key, (bins.get(key) || 0) + 1);
  }
  const mrg = srg / n, myb = syb / n;
  const sdrg = Math.sqrt(Math.max(0, srg2 / n - mrg * mrg));
  const sdyb = Math.sqrt(Math.max(0, syb2 / n - myb * myb));
  const colorful = Math.hypot(sdrg, sdyb) + 0.3 * Math.hypot(mrg, myb);
  const [backdrop = 0, ...rest] = [...bins.values()].sort((a, b) => b - a);
  const inked = n - backdrop;
  // Almost all one colour: nothing left to call a graphic.
  const flatShare = inked > n * MIN_INKED ? rest.slice(0, FLAT_TOP - 1).reduce((s, v) => s + v, 0) / inked : 0;
  return { colorful, flatShare, subjectSharp: subjectSharpness(d, w, h) };
}

/**
 * Sharpness of the sharpest part of the photo, not of the whole: a close-up
 * with a soft background (bokeh) is a good food photo, and the whole-photo
 * measure in photo-coach reads it as blurry. Laplacian variance per tile of a
 * 4x4 grid; the second-sharpest tile, so one noisy corner does not decide.
 */
export function subjectSharpness(d, w, h) {
  const tiles = [];
  const tw = Math.floor(w / GRID), th = Math.floor(h / GRID);
  if (tw < 3 || th < 3) return 0;
  const L = (x, y) => { const o = (y * w + x) * 4; return (0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2]) / 255; };
  for (let ty = 0; ty < GRID; ty++) for (let tx = 0; tx < GRID; tx++) {
    let s = 0, s2 = 0, c = 0;
    for (let y = ty * th + 1; y < (ty + 1) * th - 1; y++) for (let x = tx * tw + 1; x < (tx + 1) * tw - 1; x++) {
      const v = 4 * L(x, y) - L(x - 1, y) - L(x + 1, y) - L(x, y - 1) - L(x, y + 1);
      s += v; s2 += v * v; c++;
    }
    tiles.push((s2 / c - (s / c) ** 2) * 1e4);
  }
  tiles.sort((a, b) => b - a);
  return tiles[1];
}

/** Points for the first band `value` falls under (`[limit, points]`, strictest first). */
const under = (value, bands) => (bands.find(([limit]) => value < limit) || [0, 0])[1];

/**
 * One score, 0–100, for a photo as the business's first photo. Returns the
 * score and the reasons that cost points, worst first, so the UI can say why.
 * `a` = size, bars and light (`rankOne` builds it), `s` = coverSignals.
 */
export function coverScore(a, s) {
  const tooLight = a.mean > 0.82;
  const clipped = a.clipped > 0.12;
  const costs = [
    ["small", under((a.width * a.height) / 1e6, [[0.25, 30], [0.3, 12]])],
    ["blurry", under(s.subjectSharp, [[6, 30], [12, 12]])],
    ["dark", under(a.mean, [[0.25, 25], [0.33, 10]])],
    // Too light overall, or a lot of blown-out white: one cost, the larger.
    ["bright", tooLight ? 12 : clipped ? 10 : 0],
    ["flat", a.p98 - a.p02 < 0.5 ? 6 : 0],
    ["bars", a.barShare > 0.05 ? 30 : 0],
    ["graphic", s.flatShare > 0.6 ? 30 : s.flatShare > 0.55 ? 12 : 0],
    ["grey", under(s.colorful, [[15, 12], [25, 5]])],
    ["crop", under(cropKeep(a.width, a.height), [[0.6, 15], [0.8, 5]])],
  ];
  const reasons = costs.filter(([, pts]) => pts > 0).map(([id, pts]) => ({ id, pts }));
  reasons.sort((x, y) => y.pts - x.pts);
  const score = Math.max(0, 100 - reasons.reduce((t, r) => t + r.pts, 0));
  return { score, reasons };
}

/**
 * Light of the photo: mean, the 2% and 98% points, and the share of blown-out
 * white. photo-coach reads light as «how much would its tone curve change»,
 * which says whether to fix it, not how it looks as a cover.
 */
function lightStats(img) {
  const hist = new Uint32Array(256);
  const { data: d } = img;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) {
    const l = Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    hist[l]++;
    sum += l;
  }
  const n = d.length / 4;
  const at = (p) => {
    let acc = 0;
    for (let i = 0; i < 256; i++) if ((acc += hist[i]) >= n * p) return i / 255;
    return 1;
  };
  return { mean: sum / n / 255, p02: at(0.02), p98: at(0.98), clipped: (hist[253] + hist[254] + hist[255]) / n };
}

/** Measures one photo. `img` = working-size ImageData, `orig` = {width, height}. */
export function rankOne(img, orig) {
  const report = analyzePhoto(img, orig);
  const b = report.bars;
  const barShare = b ? 1 - (b.w * b.h) / (img.width * img.height) : 0;
  const a = { width: orig.width, height: orig.height, barShare, ...lightStats(img) };
  const s = coverSignals(img);
  return { ...coverScore(a, s), analysis: a, signals: s };
}

/**
 * Given scored photos in gallery order (index 0 = today's cover), returns the
 * order by score, the suggested cover (or null) and the flaw of today's cover
 * that the suggestion is about. Equal scores keep the owner's order. Nothing
 * is suggested when every photo has screenshot bars: reordering cannot help,
 * the upload crop does (MEH-4817).
 */
export function suggestCover(scored) {
  const none = { order: (scored || []).map((_, i) => i), suggest: null, flaw: null };
  if (!scored || scored.length < 2) return none;
  const order = scored.map((_, i) => i).sort((x, y) => scored[y].score - scored[x].score || x - y);
  if (scored.every((r) => r.reasons.some((c) => c.id === "bars"))) return { ...none, order };
  const flaw = scored[0].reasons.find((c) => !NOT_A_FLAW.has(c.id) && c.pts >= FLAW_MIN_POINTS) || null;
  const best = order[0];
  const ok = best !== 0 && flaw &&
    scored[best].score >= SUGGEST_MIN_SCORE &&
    scored[best].score - scored[0].score >= SUGGEST_MARGIN;
  return { order, suggest: ok ? best : null, flaw: ok ? flaw.id : null };
}
