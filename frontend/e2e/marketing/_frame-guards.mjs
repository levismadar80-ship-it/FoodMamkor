/**
 * Module:   _frame-guards
 * Purpose:  What every picture of the demo business is refused on before it is
 *           kept: a test business in the frame, a frame that is still loading,
 *           a frame of one flat colour.
 * Does NOT: open pages or write files.
 * Related:  join-screenshots.mjs (the /join pictures and clips, where these
 *           checks were first written), site-pictures.mjs (the guides and
 *           /join/orders).
 * History:  Moved out of join-screenshots.mjs, unchanged, when a second script
 *           needed them (MEH-4407, 24/12/2026).
 */
// `sharp` IS NOT DECLARED IN package.json — it resolves transitively.
// Measured 2026-11-08: `node_modules/sharp` is 0.35.3, pulled in by Next.js
// (package-lock.json), and `frontend/scripts/compress-qa-screenshots.mjs`
// already imports it the same way. A lockfile or Next change that drops it
// breaks this script at import time, before the pre-flight can report
// anything. The proper fix is an explicit devDependency, which needs Sapir's
// sign-off per regression rule 8 — until then this line is the warning.
import sharp from "sharp";

// TEST_ROW IS ONE SPELLING, NOT THE WHOLE SET (run 3, 21/11). A frame passed
// with «דמו גולדן — סדנת בוקר … לבדיקות האוטומטיות» in it, and search-diet
// would have passed with «דמו QA — מטבח…»: neither carries "(בדיקה)". So a
// frame is also refused on the other names test fixtures are given. «דמו» is
// matched as a whole word only, so «דמות» or «לדוגמה» (MARKER_CSS) never hit.
export const TEST_MARKS = [/\(בדיקה\)/, /לבדיקות/, /(^|[^א-ת])דמו($|[^א-ת])/, /\bQA\b/];
export function testMarkLine(text) {
  return (text || "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => TEST_MARKS.some((re) => re.test(l)));
}

// A WRITTEN FILE IS NOT A CAPTURED SHOT — ASSERT THE PIXELS.
//
// On 2026-11-08 this script reported «✓ page-hero.webp» five times and wrote
// five files holding a single colour. Measured: every pixel of page-hero,
// page-products, page-contact, reviews and offer was the same grey, while the
// DOM behind them was complete — right text, opacity 1, fonts loaded. The run
// said 19/24 captured; five of those nineteen showed nothing. That is exactly
// what this file's header calls worse than a missing picture, because it
// passes review.
//
// The floor is derived from that run, not guessed — see assertNotFlat below
// for the measured spread on both sides of it. The thinnest real shot
// (dash-qr, a QR code on white) is what sets how low this can go, so it is
// named there rather than left for the next person to rediscover by tripping
// it.
const FLAT_FRAME_STDEV = 2;

// A NOT-FLAT FRAME IS NOT A RENDERED FRAME.
//
// FLAT_FRAME_STDEV catches a frame of one colour. It does not catch a frame
// whose only content is chrome: measured 2026-11-08, dash-qr (empty page
// under the tab bar), dash-insights («טעינת סטטיסטיקות…») and dash-recipes
// (four grey skeleton rows) all cleared the floor at 8.38, 13.10 and 21.80
// and were written and counted as captured. The tab bar and the skeleton
// shapes supply the variance; the subject supplies none.
//
// Both shots gate on `main`, which is visible the instant the route mounts
// while its data is still in flight, so `waitFor({state:"visible"})` is
// satisfied by an empty page. This asks the frame directly whether it is
// still loading.
const LOADING_TEXT = /בטעינה|טעינת|טוען|מכינים את התמונה/;
const SKELETON_SELECTOR = '[class*="skeleton"]';

// Throws when the framed element is still a loading state. Runs BEFORE the
// write, for the same reason as assertNotFlat: a loading screen on disk is a
// picture that passes review.
export async function assertNotLoading(locator, label) {
  const { skeletons, text } = await locator.evaluate(
    (el, sel) => ({
      // One that is not drawn (the map inside a closed section) is in no picture.
      skeletons: [...el.querySelectorAll(sel)].filter((n) => n.getClientRects().length > 0).length,
      text: (el.innerText || "").trim(),
    }),
    SKELETON_SELECTOR,
  );
  if (skeletons > 0) {
    throw new Error(
      `the frame is still a skeleton — ${skeletons} placeholder element(s) ` +
        `inside it. ${label}`,
    );
  }
  const hit = text.split("\n").map((l) => l.trim()).find((l) => LOADING_TEXT.test(l));
  if (hit) {
    throw new Error(`the frame is still loading — «${hit.slice(0, 50)}». ${label}`);
  }
}

// IT MEASURES THE FRAME ABOVE MARKER_CSS, NOT THE WHOLE FRAME.
//
// MARKER_CSS stamps «עסק ונתונים לדוגמה» into the bottom of every clip frame.
// That label is this script's own ink, and it is enough to clear a floor on
// its own: the four blank posters of 2026-11-08 — white frames carrying
// nothing but the label — measured 5.81 over the whole frame, against 7.71
// for the thinnest real shot. A guard separating 5.81 from 7.71 is a coin
// toss. Measured over the top 85% instead, the same files read 0.00 and the
// thinnest real one 8.38 — the label is excluded, so the number describes the
// page rather than the overlay.
//
//   blank above the marker   clip-page / clip-contact / clip-trust /
//                            clip-found posters: 0.00
//   real                     dash-qr 8.38 · dash-insights 13.10 ·
//                            dash-group-buys 23.28 · dash-share-kit 27.98 ·
//                            rescue-bag 41.07 · recipe 58.15 ·
//                            dash-rescue 65.31 · clip-insights 95.99 ·
//                            group-buy 115.16
//
// `.extract()` must be materialised with `.toBuffer()` before `.stats()`:
// chained onto the same pipeline, `stats()` reads the ORIGINAL image and the
// crop is silently ignored. It returns a plausible number either way — the
// first version of this check measured all 15 files and printed the uncropped
// value for every one of them.
//
// Throws rather than returning a boolean: a caller that forgot to check one
// would write the blank file and report success, which is the defect this
// exists to prevent. It does not catch — if sharp cannot read the file, that
// is a failed capture, not a clean one.
export async function assertNotFlat(file, label) {
  const meta = await sharp(file).metadata();
  const height = Math.max(1, Math.floor(meta.height * 0.85));
  const cropped = await sharp(file)
    .extract({ left: 0, top: 0, width: meta.width, height })
    .toBuffer();
  const stats = await sharp(cropped).stats();
  const stdev = Math.max(...stats.channels.map((c) => c.stdev));
  if (stdev < FLAT_FRAME_STDEV) {
    throw new Error(
      `the frame is flat — one colour above the demo marker (max channel ` +
        `stdev ${stdev.toFixed(2)}, floor ${FLAT_FRAME_STDEV}). ${label}`,
    );
  }
}
