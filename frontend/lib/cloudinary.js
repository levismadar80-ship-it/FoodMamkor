// @ts-check

// Cloudinary URL helper — injects f_auto,q_auto so images ship as WebP/AVIF
// with automatic quality. Safe for non-Cloudinary URLs (returned unchanged).
//
// Example (no options):
//   https://res.cloudinary.com/demo/image/upload/v1/foo.jpg
// becomes:
//   https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/v1/foo.jpg
//
// Example (aspectRatio="4:3"):
//   https://res.cloudinary.com/demo/image/upload/v1/foo.jpg
// becomes:
//   https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_fill,g_auto,ar_4:3/v1/foo.jpg
//
// c_fill + g_auto = smart-crop to the requested aspect ratio using
// Cloudinary's saliency model (keeps faces / main subject). Used by
// ProducerCard so portrait producer photos don't crop heads off at 4:3.
//
// MEH-788: `width` (positive integer) caps the delivered width. Without
// aspectRatio it pairs with c_limit (downscale only — never upscales a
// smaller original); with aspectRatio the w_ rides the existing c_fill.
// Used by HomeHero so the 4032px hero original ships at w_1920.

import { MARKET } from "./site-region.js"; // MEH-4443

// MEH-2001: that width was OPT-IN, and almost nothing opted in — so every
// other call site delivered the full original. Cloudinary support measured
// a 5886px / 2.43MB WebP rendered into a 1437px box; unbounded delivery ran
// the account to 109.85 of 25 credits (99.6% bandwidth) and suspended it.
// A call with no usable width now falls back to this cap.
//
// c_limit, never c_fill/c_fit: no crop, and never an upscale of a smaller
// original. No dpr_auto — it would multiply bandwidth on retina, which is
// the opposite of the point.
export const DEFAULT_MAX_WIDTH = 1200;

// Pure: the caller's width when it is usable, else null. Extracted rather
// than inlined so optimizeCloudinary's complexity stays where MEH-443 left
// it (12) instead of climbing with the MEH-2001 branch.
function usableWidth(width) {
  return Number.isInteger(width) && width > 0 ? width : null;
}

// MEH-3613 (CodeQL js/incomplete-url-substring-sanitization): a URL is a
// Cloudinary delivery URL when its HOST is res.cloudinary.com — not when the
// string merely appears somewhere in it (`https://evil.example/?res.cloudinary.com`).
// A relative or unparsable URL is not one.
export function isCloudinaryUrl(url) {
  if (!url || typeof url !== "string") return false;
  try {
    return new URL(url).hostname === "res.cloudinary.com";
  } catch {
    // not a URL at all, so not a Cloudinary one
    return false;
  }
}

// MEH-4190: Cloudinary's Free plan forbids a CDN in front of it (AUP §4.2), so
// the backend copies every stored photo into Cloudflare R2
// (backend/app/services/image_mirror.py) and img.mehamakor.co.il serves the
// copy (infra/cloudflare/image-cache/worker.js; a missing copy is a 302 back to
// Cloudinary). The key is <crop>/w<width>/<path after /upload/>. Only shapes
// and widths the backend writes are mapped; anything else stays on Cloudinary.
export const R2_IMAGE_HOST = `https://img.${MARKET.siteDomain}`;
const OUR_CLOUD = "dfzpscjks";
const R2_CROPS = { "4:3": "4x3", "16:10": "16x10", "1:1": "1x1", "16:9": "16x9" };
const R2_WIDTHS = [320, 640, DEFAULT_MAX_WIDTH];
// Same shape as _PLAIN_UPLOAD in image_mirror.py: an untransformed,
// versioned upload of our own cloud.
const PLAIN_UPLOAD = new RegExp(
  `^https://res\\.cloudinary\\.com/${OUR_CLOUD}/image/upload/(v\\d+/[A-Za-z0-9_./-]+\\.(?:jpe?g|png|webp|gif|heic|heif|avif))$`,
  "i"
);

// The backend also writes w1920 for these two shapes when the source is wider
// than 1200 (WIDE_WIDTH / WIDE_RATIOS in image_mirror.py). Uploads are capped
// at 1200, so only the site's own photos (the home hero) have one.
const R2_WIDE_WIDTH = 1920;
const R2_WIDE_CROPS = new Set(["16x9", "o"]);

// Smallest stored width that covers the request; null above 1200. Uploads
// are stored at most 1200 wide, so a wider request has no copy: it stays on
// Cloudinary exactly as before (a w1920 key would 302 to an upscaling
// c_fill, MEH-2001's bandwidth shape). `wide` is the caller's word that the
// source is wider than 1920 (a site photo, never an upload): then a request
// above 1200 gets the w1920 copy.
function r2Width(width, crop, wide) {
  const want = width ?? DEFAULT_MAX_WIDTH;
  const stored = R2_WIDTHS.find((w) => w >= want);
  if (stored) return stored;
  return wide && R2_WIDE_CROPS.has(crop) && want <= R2_WIDE_WIDTH ? R2_WIDE_WIDTH : null;
}

/** @param {string} url @param {{aspectRatio?: string, width?: number, wide?: boolean}} opts */
function r2Url(url, opts = {}) {
  const m = PLAIN_UPLOAD.exec(url);
  if (!m || /\.\.|\/\/|\/kashrut\//.test(m[1])) return null;
  const ar = opts.aspectRatio;
  const crop = ar ? R2_CROPS[ar] : "o";
  if (!crop) return null;
  const width = r2Width(usableWidth(opts.width), crop, opts.wide === true);
  return width ? `${R2_IMAGE_HOST}/${crop}/w${width}/${m[1]}` : null;
}

// MEH-4190 (14/12): Cloudinary's strict transformations. With it on, Cloudinary
// makes only the transformations on an allowlist, so nobody can spend the
// quota by asking for sizes the site never uses (the way imgix, Cloudflare
// Images and Google Cloud CDN close the same hole: a fixed set of sizes).
// Every width this file asks Cloudinary for is one of these, and every crop
// one of these ratios. The allowlist is
// backend/app/data/cloudinary_allowed_transformations.json, and
// CloudinaryStrictAllowlist.test.js fails when the two drift apart.
export const CLOUDINARY_WIDTHS = [320, 640, DEFAULT_MAX_WIDTH, 1920];
export const CLOUDINARY_RATIOS = ["4:3", "16:10", "1:1", "16:9", "3:2", "3:4"];

// The smallest allowed width that covers the request, as the R2 path picks.
// Above 1200 the nearer of 1200 and 1920: with c_fill a 1920 would upscale
// an upload (stored at most 1200 wide) and spend bandwidth for nothing.
function allowedWidth(width) {
  if (width <= DEFAULT_MAX_WIDTH) return CLOUDINARY_WIDTHS.find((w) => w >= width) ?? DEFAULT_MAX_WIDTH;
  return width - DEFAULT_MAX_WIDTH < 1920 - width ? DEFAULT_MAX_WIDTH : 1920;
}

// MEH-4190 (14/12): the link-preview copy (og:image), a 1200x630 JPEG the
// backend writes beside the WebP copies (image_mirror.py OG_RATIO). JPEG
// because not every chat app's preview reads WebP. Null when the URL is not a
// plain versioned upload of our cloud: the caller keeps the Cloudinary
// transformation it used before.
/** @param {string} url */
export function r2OgUrl(url) {
  if (!url || typeof url !== "string") return null;
  const ours = BUSINESS_PHOTO.exec(url); // MEH-4225
  if (ours) return `${ours[1]}/og.jpg`;
  const m = PLAIN_UPLOAD.exec(url);
  if (!m || /\.\.|\/\/|\/kashrut\//.test(m[1])) return null;
  return `${R2_IMAGE_HOST}/og/w1200/${m[1]}`;
}

// MEH-4837, MEH-4839: a review photo, a praise screenshot and an order photo are
// ours only (never on Cloudinary), in two sizes written by
// backend/app/services/people_photos.py: the photo, and a copy 320px wide beside
// it. A profile photo and an owner photo have one size, 400px.
const PEOPLE_PHOTO = new RegExp(`^(${R2_IMAGE_HOST.replaceAll(".", "\\.")}/people/(?:test/)?(?:reviews|praise|orders)/[0-9a-f]{20}/[0-9a-f]{32})\\.jpg$`);
const PEOPLE_THUMB_WIDTH = 320;

/** @param {string} url @param {number | null} width */
function peoplePhotoUrl(url, width) {
  const m = PEOPLE_PHOTO.exec(url);
  return m && width && width <= PEOPLE_THUMB_WIDTH ? `${m[1]}-${PEOPLE_THUMB_WIDTH}.jpg` : url;
}

// MEH-4225: a new photo of a business is ours only, never on Cloudinary. The
// sizes sit beside it, written by backend/app/services/business_photos.py; the
// Worker answers a size that is not there yet with the photo itself.
const BUSINESS_PHOTO = new RegExp(`^(${R2_IMAGE_HOST.replaceAll(".", "\\.")}/photos/(?:test/)?[0-9a-f]{20}/[0-9a-f]{32})\\.(?:jpg|png)$`);

/** @param {string} url @param {{aspectRatio?: string, width?: number}} opts */
function businessPhotoUrl(url, opts) {
  const m = BUSINESS_PHOTO.exec(url);
  if (!m) return null;
  const crop = (opts.aspectRatio && R2_CROPS[opts.aspectRatio]) || "o";
  const width = allowedWidth(usableWidth(opts.width) ?? DEFAULT_MAX_WIDTH);
  return `${m[1]}/${crop}-w${R2_WIDE_CROPS.has(crop) ? width : Math.min(width, DEFAULT_MAX_WIDTH)}.webp`;
}

/** Is this a photo we store, at Cloudinary or in our own bucket? Then the
 * browser may load it and a link card may name it; an outside address is not.
 * @param {unknown} url */
export function isStoredPhoto(url) {
  return typeof url === "string" && (isCloudinaryUrl(url) || BUSINESS_PHOTO.test(url));
}

export function optimizeCloudinary(url, opts = {}) {
  if (!url || typeof url !== "string") return url;
  if (!isCloudinaryUrl(url)) return businessPhotoUrl(url, opts) ?? peoplePhotoUrl(url, usableWidth(opts.width));
  // Already transformed — leave it alone.
  if (/\/upload\/[^/]*(f_auto|q_auto)/.test(url)) return url;
  // MEH-4190: one of the allowed widths from here on, so the R2 copy and the
  // Cloudinary fallback answer the same size (a 1280 cover gets the 1200 copy).
  const asked = usableWidth(opts.width);
  const width = asked ? allowedWidth(asked) : null;
  // MEH-4190: our own copy in R2 when one exists for this shape and width. A
  // wide site photo (the home hero) keeps its own srcset widths: R2 has its
  // 1920 copy, and r2Width already picks among the stored ones.
  const own = r2Url(url, { ...opts, width: (opts.wide === true ? asked : width) ?? undefined });
  if (own) return own;

  const parts = ["f_auto", "q_auto"];
  const ar = opts.aspectRatio;
  // A ratio outside the allowlist is not cropped at Cloudinary (c_limit).
  const hasAspect = typeof ar === "string" && CLOUDINARY_RATIOS.includes(ar);
  if (hasAspect) {
    parts.push("c_fill", "g_auto", `ar_${ar}`);
  }
  if (!hasAspect) {
    // Width-only path — always capped. c_limit never upscales, so the
    // fallback is safe on an original of any size.
    parts.push("c_limit", `w_${width ?? DEFAULT_MAX_WIDTH}`);
  } else if (width) {
    // Intentional: with aspectRatio, w_ rides c_fill — which MAY upscale a
    // smaller original (fill semantics). HomeHero used to combine both
    // (ar_16:9 + w_1920; it is served from R2 since MEH-4190, and this path
    // is its fallback only). DEFAULT_MAX_WIDTH is deliberately NOT applied
    // here for that reason: c_fill + w_1200 would upscale every original
    // narrower than 1200px and spend more bandwidth, not less. Capping the
    // c_fill call sites means giving each one an explicit width.
    parts.push(`w_${width}`);
  }
  return url.replace("/upload/", `/upload/${parts.join(",")}/`);
}

// A small copy of a photo, shown softly while the full photo loads, so the
// slot shows the photo at once instead of an empty box (LQIP). Big sites do
// it two ways: a hash stored per image and decoded in the browser (Wolt's
// BlurHash), or a small copy from the image host (Medium, Cloudinary's own
// recipe). This is the second, and only from our R2 copies (MEH-4190): the
// 320px copy the backend already writes for every stored photo (~7 KB), so
// it costs no Cloudinary credit, no column and no migration. Null when the
// photo has no R2 copy (an outside photo, or one already transformed): then
// the caller shows no preview rather than send traffic to Cloudinary.
// Used by ProducerCard (blurred, lib note 15/12) and ImageGallery (04/12).
const PREVIEW_WIDTH = 320;

/** @param {string | null | undefined} url @param {{aspectRatio?: string}} [opts] */
export function previewPhotoUrl(url, opts = {}) {
  const small = optimizeCloudinary(url, { aspectRatio: opts.aspectRatio, width: PREVIEW_WIDTH });
  return typeof small === "string" && small.startsWith(`${R2_IMAGE_HOST}/`) ? small : null;
}

// MEH-1229: Per-surface producer-image aspect ratios — the single source of
// truth for crop ratios across the site. Every producer / product / event
// image delivery imports its ratio from here and passes it to
// `optimizeCloudinary`'s `aspectRatio`, so the same uploaded photo crops
// identically on every surface. That per-surface consistency is what
// separates "a brand" from "another AI directory" (visibility research,
// 16/07, template 05 — recommendation #1).
//
// Brand LOCK (05-photography-style + onboarding email #3): consistency here
// means crop + f_auto/q_auto/dpr ONLY. No auto color-grade / filters — that
// is a separate brand-book decision (brand-book-precedes-code). The blur on
// a card's loading preview (previewPhotoUrl) is not a filter on the photo:
// it shows only until the photo itself has loaded, then it is removed.
//
// Surfaces that intentionally OPT OUT (full/intrinsic photo, no fixed crop) —
// they still ship through optimizeCloudinary for f_auto,q_auto:
//   - ProducerDetail <ImageGallery> hero + <Lightbox>: art-directed showcase
//     whose cells have several shapes; one crop would distort them.
//   - MapProducerCard thumbnail: MEH-1133 measures the loaded image's
//     intrinsic aspect to letterbox wide logos (object-contain) — a server
//     crop would collapse that ratio and break the logo path.
export const IMAGE_RATIOS = {
  card: "4:3", // dashboard-edit photo grid · recipe card
  featured: "4:3", // HomeFeaturedProducer — landscape photo beside the sand panel (MEH-2441; was the 4:5 MEH-1214 portrait)
  strip: "16:10", // horizontal producer strips (home recently-viewed, friday-delivery)
  square: "1:1", // ProducerCard grid tile (Sapir 23/12: taller than 4:3) · square thumbnails: products, map-marker popup, event/product thumbs
  banner: "16:9", // wide bg-cover banners: map bottom-sheet, event & experience images
};
