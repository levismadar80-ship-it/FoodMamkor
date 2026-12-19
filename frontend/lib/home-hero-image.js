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

// MEH-4190 (14/12): phones up to 420px get the same 16:9 set as the rest of
// the phone range. MEH-4519 item 2 gave them a centred 4:3 crop instead, a
// two-step Cloudinary chain that R2 does not store, so every visit on most
// phones still downloaded the hero from Cloudinary (the free plan's credits).
// In a box no wider than 4:3, CSS cover of the 16:9 copy shows its centre 4:3.
// The copy is centre-cropped (image_mirror.py, not g_auto), so the frame can sit
// a little higher or lower than the old chain's, as it already does at 421px and
// up since MEH-4190. The unseen sides are downloaded from R2, which is free.

/**
 * The media query the hero layer's phone class compiles to (Tailwind 3
 * `max-[639px]:` = `@media (max-width: 639px)`, 639px itself included) and its
 * exact complement, so a preload never fetches the image the CSS does not use.
 * HomeHeroPreloadMEH4519.test.js compiles the real class and compares.
 */
export const HERO_PHONE_MEDIA = "(max-width: 639px)";
export const HERO_WIDE_MEDIA = "not all and (max-width: 639px)";

/**
 * MEH-4519: the hero photo is the LCP element, and as a CSS background it is
 * found only after the stylesheet (PageSpeed 11/12: «LCP request discovery»,
 * resource load delay 670 ms mobile, 1,170 ms desktop). Preload the very URL
 * the hero layer's CSS picks, with high priority, and nothing else: on /he the
 * 16:9 phone set up to 639px and w_1920 above it; /en has no phone set.
 * @param {string} locale
 */
export function preloadHeroImage(locale) {
  if (locale === "he") {
    preload(HERO_PHONE_1X, {
      as: "image",
      fetchPriority: "high",
      imageSrcSet: HERO_PHONE_SRCSET,
      media: HERO_PHONE_MEDIA,
    });
    preload(HERO_IMAGE, { as: "image", fetchPriority: "high", media: HERO_WIDE_MEDIA });
    return;
  }
  preload(HERO_IMAGE, { as: "image", fetchPriority: "high" });
}
