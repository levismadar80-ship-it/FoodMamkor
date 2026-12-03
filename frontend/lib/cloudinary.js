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
//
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

// MEH-4190: our own Cloudinary images are delivered through
// img.mehamakor.co.il, a Cloudflare Worker that caches them
// (infra/cloudflare/image-cache/worker.js). Cloudinary then serves and bills
// each image once per Cloudflare cache, not once per visitor. The Worker only
// serves our cloud, and it drops query strings, so a URL with a query or a
// fragment, or another cloud's URL, stays on res.cloudinary.com.
export const IMAGE_CACHE_HOST = "img.mehamakor.co.il";
const CLOUDINARY_HOSTS = new Set(["res.cloudinary.com", IMAGE_CACHE_HOST]);
const CACHED_PATH = /^\/dfzpscjks\/image\/(upload|fetch)\//;

// MEH-3613 (CodeQL js/incomplete-url-substring-sanitization): a URL is a
// Cloudinary delivery URL when its HOST is res.cloudinary.com (or the
// MEH-4190 cache host in front of it) — not when the string merely appears
// somewhere in it (`https://evil.example/?res.cloudinary.com`).
// A relative or unparsable URL is not one.
export function isCloudinaryUrl(url) {
  if (!url || typeof url !== "string") return false;
  try {
    return CLOUDINARY_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

// Pure: the same image through the cache host when the Worker can serve it.
// Only the origin is swapped, by prefix, so the path stays byte-for-byte what
// the caller gave (URL#toString would re-encode it).
const ORIGIN_PREFIX = "https://res.cloudinary.com/";
function viaImageCache(url) {
  if (!url.startsWith(ORIGIN_PREFIX)) return url;
  const u = new URL(url);
  if (!CACHED_PATH.test(u.pathname) || u.search || u.hash) return url;
  return `https://${IMAGE_CACHE_HOST}/${url.slice(ORIGIN_PREFIX.length)}`;
}

export function optimizeCloudinary(url, opts = {}) {
  if (!url || typeof url !== "string") return url;
  if (!isCloudinaryUrl(url)) return url;
  // Already transformed — keep the transform, only move the host.
  if (/\/upload\/[^/]*(f_auto|q_auto)/.test(url)) return viaImageCache(url);

  const parts = ["f_auto", "q_auto"];
  const ar = opts.aspectRatio;
  const hasAspect = ar && typeof ar === "string" && /^\d+:\d+$/.test(ar);
  if (hasAspect) {
    parts.push("c_fill", "g_auto", `ar_${ar}`);
  }
  const width = usableWidth(opts.width);
  if (!hasAspect) {
    // Width-only path — always capped. c_limit never upscales, so the
    // fallback is safe on an original of any size.
    parts.push("c_limit", `w_${width ?? DEFAULT_MAX_WIDTH}`);
  } else if (width) {
    // Intentional: with aspectRatio, w_ rides c_fill — which MAY upscale a
    // smaller original (fill semantics). HomeHero combines both (ar_16:9 +
    // w_1920) — safe there because the 4032px hero original only ever
    // downscales to 1920. DEFAULT_MAX_WIDTH is deliberately NOT applied
    // here for that reason: c_fill + w_1200 would upscale every original
    // narrower than 1200px and spend more bandwidth, not less. Capping the
    // c_fill call sites means giving each one an explicit width.
    parts.push(`w_${width}`);
  }
  return viaImageCache(url.replace("/upload/", `/upload/${parts.join(",")}/`));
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
// is a separate brand-book decision (brand-book-precedes-code).
//
// Surfaces that intentionally OPT OUT (full/intrinsic photo, no fixed crop) —
// they still ship through optimizeCloudinary for f_auto,q_auto:
//   - ProducerDetail <ImageGallery> hero + <Lightbox>: art-directed showcase
//     whose cells have several shapes; one crop would distort them.
//   - MapProducerCard thumbnail: MEH-1133 measures the loaded image's
//     intrinsic aspect to letterbox wide logos (object-contain) — a server
//     crop would collapse that ratio and break the logo path.
export const IMAGE_RATIOS = {
  card: "4:3", // ProducerCard grid tile · dashboard-edit photo grid · recipe card
  featured: "4:3", // HomeFeaturedProducer — landscape on the green band (MEH-2441, Sapir 27/10; was the 4:5 MEH-1214 portrait)
  strip: "16:10", // horizontal producer strips (home recently-viewed, friday-delivery)
  square: "1:1", // square thumbnails: products, map-marker popup, event/product thumbs
  banner: "16:9", // wide bg-cover banners: map bottom-sheet, event & experience images
};
