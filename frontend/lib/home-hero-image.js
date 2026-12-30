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
import { isDefaultLocale } from "@/i18n/languages";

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
// MEH-2850 / MEH-4519: on /he below 640px every phone gets one file, the w1200
// R2 copy. The photo is shown ≤704 CSS px wide there (cover of a 16:9 image in
// a layer ≤396px tall), under a dark scrim and the headline. Until 22/12 an
// image-set gave 2x and 3x phones, which is almost every real phone, the w1920
// copy: 282 KB instead of 141 KB. R2 stores no width between the two. A 3x
// phone of 390px draws ~1364 device px, so the copy is stretched by ~14%; the
// two real screens side by side look the same (22/12).
// 29/12 (MEH-4467): that copy goes through /_next/image at 1080, like the
// photos of the business cards: 83 KB instead of 141. The live home page was
// 4% over the page-weight budget (scripts/checks/lighthouserc.cjs), and this
// was its heaviest file. Side by side at 3x the two look the same (29/12).
// /en is NOT included: its band is taller (443–472px, longer copy) so its photo
// is shown up to ~978 CSS px — /en keeps w_1920. 640px and up: unchanged.
export const HERO_PHONE_SOURCE = optimizeCloudinary(HERO_SRC, { aspectRatio: "16:9", width: 1200, wide: true });
// 1080 is one of Next's own deviceSizes; the optimizer refuses any other width.
export const HERO_PHONE_IMAGE = `/_next/image?url=${encodeURIComponent(HERO_PHONE_SOURCE)}&w=1080&q=75`;

// MEH-4190 (14/12): phones up to 420px get the same 16:9 copy as the rest of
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
 * phone image up to 639px and w_1920 above it; /en has no phone copy.
 * @param {string} locale
 */
export function preloadHeroImage(locale) {
  if (isDefaultLocale(locale)) {
    preload(HERO_PHONE_IMAGE, { as: "image", fetchPriority: "high", media: HERO_PHONE_MEDIA });
    preload(HERO_IMAGE, { as: "image", fetchPriority: "high", media: HERO_WIDE_MEDIA });
    return;
  }
  preload(HERO_IMAGE, { as: "image", fetchPriority: "high" });
}
