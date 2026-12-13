// @ts-check
/**
 * The home hero photo's URLs, in a plain module (not "use client") so the
 * server page (app/[locale]/page.js) can preload the URLs the hero CSS picks
 * (MEH-4519: PageSpeed «LCP request discovery» —
 * a CSS background is found only after the stylesheet, 670 ms late on mobile).
 * HomeHero.jsx re-exports them; HomeWeightMEH2850.test.jsx holds the widths.
 */
import { preload } from "react-dom";
import { optimizeCloudinary } from "@/lib/cloudinary";

// MEH-788: Cloudinary produce photo (4032×3024 4:3 original). Smart-cropped to
// a wide 16:9 band via g_auto (c_fill,g_auto,ar_16:9 — Cloudinary's saliency
// model) so the produce is framed intentionally, NOT center-sliced: a downward-
// angle 4:3 source under CSS center-cover sliced the crate-tops. CSS cover then
// fills the height-capped band from the g_auto-framed, subject-centered 16:9, so
// the produce survives the final crop on both mobile + desktop. w_1920 downscales
// the 4032 original (never upscales). f_auto,q_auto via the helper.
// REUSES: components/ProducerCard.jsx (optimizeCloudinary aspectRatio + g_auto)
const HERO_MAX_WIDTH = 1920;
// MEH-4190: served from our R2 copies (16x9 at w1200 / w1920); `wide: true`
// lets optimizeCloudinary map a 16:9 hero onto them. The version segment is
// what the R2 key is built from (cloudinary-versioned-url-guard.sh).
const HERO_SRC = "https://res.cloudinary.com/dfzpscjks/image/upload/v1781214583/home/hero-produce.jpg";
export const HERO_IMAGE = optimizeCloudinary(HERO_SRC, { aspectRatio: "16:9", width: HERO_MAX_WIDTH, wide: true });
// MEH-2850 (Sapir 08/11: shrink the home page, nothing visible may change):
// on /he below 640px the photo is shown ≤704 CSS px wide (cover of a 16:9
// image in a layer ≤396px tall: the band ≤360px plus the -5% inset each side —
// measured on production at 320–639px) and the Ken Burns drift scales it to
// ≤1.06 → ≤746 CSS px. Enlarged text (130%) grows the layer to ~461px, so 1x/2x
// fall a few percent short on paper; measured with the real photo against
// w_1920 it stays indistinguishable (PSNR 44dB at 2x, 41dB at 1x). Every phone still gets at least that many device pixels: 1x → w_828
// (needs ≤746), 2x → w_1600 (≤1492), 3x → w_1920 (as before — a 3x phone
// already received the cap). Lighthouse's mobile profile (DPR 1.75) gets
// w_1600 instead of w_1920. /en is NOT included: its band is taller (443–472px,
// longer copy) so its photo is shown up to ~978 CSS px and w_828/w_1600 would
// be short of it — /en keeps w_1920 everywhere. 640px and up: unchanged.
// -webkit-image-set, not image-set: inside a custom property an unsupported
// value does not fall back, it computes to none (no photo at all), and the
// prefixed form is the one every Chrome/Safari and Firefox 90+ accept.
// Each width is explicit at its call (MEH-2010: every c_fill site is capped).
const HERO_PHONE_1X = optimizeCloudinary(HERO_SRC, { aspectRatio: "16:9", width: 828, wide: true });
// MEH-3748: a 1.75x step between them. A 1.5x–1.75x phone needs ≤746 × 1.75
// = 1306 device px, so w_1320 covers it by the same arithmetic as above, and
// it no longer downloads w_1600 (~55 KB more). 2x and 3x phones are unchanged.
// Lighthouse's mobile profile is one of those phones (DPR 1.75).
const HERO_PHONE_175X = optimizeCloudinary(HERO_SRC, { aspectRatio: "16:9", width: 1200, wide: true });
const HERO_PHONE_2X = optimizeCloudinary(HERO_SRC, { aspectRatio: "16:9", width: 1600, wide: true });
export const HERO_IMAGE_SET_PHONE = `-webkit-image-set(url("${HERO_PHONE_1X}") 1x, url("${HERO_PHONE_175X}") 1.75x, url("${HERO_PHONE_2X}") 2x, url("${HERO_IMAGE}") 3x)`;

/** The same four candidates as srcset text, for <link rel=preload imagesrcset>. */
export const HERO_PHONE_SRCSET = `${HERO_PHONE_1X} 1x, ${HERO_PHONE_175X} 1.75x, ${HERO_PHONE_2X} 2x, ${HERO_IMAGE} 3x`;

// MEH-4519 item 2: up to 420px the hero layer is never wider than 4:3
// (measured 11/12 on a local build, Ken Burns off, viewport heights 480–844px:
// its height never drops below 348px — the band's content holds it there — so
// at 420px it is 462×348, 1.328, the widest case; 320px is 352×396, 0.89; with
// 130% text it is taller still). At 430px and 480px with a short viewport it
// is 1.36–1.49, which is why the switch is at 420px and not at 480px.
// CSS cover of a 16:9 image in a box no wider than 4:3 is height-bound and
// shows only its centred 4:3 (or
// narrower) part, so the sides of the 16:9 download are never seen there.
// The narrow set is that centred 4:3 part of the SAME g_auto 16:9 frame — a
// chained transform: step 1 is the 16:9 crop the other sets use, step 2 cuts
// its centre to 4:3 — at the same pixel height as the 16:9 step it replaces
// (468 / 743 / 900 / 1080 px), so every phone gets the same pixels on screen,
// framing included. Measured 11/12 against the live 16:9 images: 1440×1080 vs
// the centre of w_1920 PSNR 56.6 dB; bytes (webp/jpeg as Cloudinary served a
// browser) 80→68, 164→135, 242→173, 323→262 KB. g_auto runs on step 1 only:
// on step 2 it would pick its own 4:3 and move the frame. 421–639px keeps the
// 16:9 set: there the box can be wider than 4:3 (up to 1.78 at 639px) and
// shows the sides. Not optimizeCloudinary: it builds one step, not a chain.
/** @param {number} width */
const heroNarrow = (width) =>
  HERO_SRC.replace(
    "/upload/",
    `/upload/c_fill,g_auto,ar_16:9/f_auto,q_auto,c_fill,g_center,ar_4:3,w_${width}/`,
  );
const HERO_NARROW_1X = heroNarrow(624);
const HERO_NARROW_175X = heroNarrow(990);
const HERO_NARROW_2X = heroNarrow(1200);
const HERO_NARROW_3X = heroNarrow(1440);
export const HERO_IMAGE_SET_NARROW = `-webkit-image-set(url("${HERO_NARROW_1X}") 1x, url("${HERO_NARROW_175X}") 1.75x, url("${HERO_NARROW_2X}") 2x, url("${HERO_NARROW_3X}") 3x)`;
export const HERO_NARROW_SRCSET = `${HERO_NARROW_1X} 1x, ${HERO_NARROW_175X} 1.75x, ${HERO_NARROW_2X} 2x, ${HERO_NARROW_3X} 3x`;

/**
 * The media query the hero layer's phone class compiles to (Tailwind 3
 * `max-[639px]:` = `@media (max-width: 639px)`, 639px itself included) and its
 * exact complement, so a preload never fetches the image the CSS does not use.
 * HomeHeroPreloadMEH4519.test.js compiles the real class and compares.
 */
export const HERO_PHONE_MEDIA = "(max-width: 639px)";
export const HERO_WIDE_MEDIA = "not all and (max-width: 639px)";
/** `max-[420px]:` = `@media (max-width: 420px)`; it comes after the 639px rule, so it wins below. */
export const HERO_NARROW_MEDIA = "(max-width: 420px)";
/**
 * 421–639px. Media Queries 4 `not (…)` inside `and`: a browser that cannot
 * parse it reads `not all` and skips this preload only (the CSS still loads
 * the image), never the reverse.
 */
export const HERO_PHONE_ONLY_MEDIA = "(max-width: 639px) and (not (max-width: 420px))";

/**
 * MEH-4519: the hero photo is the LCP element, and as a CSS background it is
 * found only after the stylesheet (PageSpeed 11/12: «LCP request discovery»,
 * resource load delay 670 ms mobile, 1,170 ms desktop). Preload the very URL
 * the hero layer's CSS picks, with high priority, and nothing else: on /he the
 * 4:3 set up to 420px, the 16:9 phone set at 421–639px and w_1920 above
 * it; /en has neither.
 * @param {string} locale
 */
export function preloadHeroImage(locale) {
  if (locale === "he") {
    preload(HERO_NARROW_1X, {
      as: "image",
      fetchPriority: "high",
      imageSrcSet: HERO_NARROW_SRCSET,
      media: HERO_NARROW_MEDIA,
    });
    preload(HERO_PHONE_1X, {
      as: "image",
      fetchPriority: "high",
      imageSrcSet: HERO_PHONE_SRCSET,
      media: HERO_PHONE_ONLY_MEDIA,
    });
    preload(HERO_IMAGE, { as: "image", fetchPriority: "high", media: HERO_WIDE_MEDIA });
    return;
  }
  preload(HERO_IMAGE, { as: "image", fetchPriority: "high" });
}
