/**
 * Module:   image-cache worker (img.mehamakor.co.il)
 * Purpose:  Cache Mehamakor's Cloudinary images at Cloudflare, so Cloudinary
 *           serves (and bills bandwidth for) each image once per data centre,
 *           not once per visitor (MEH-4189 follow-up, 02/12/2026).
 * Touches:  res.cloudinary.com (origin fetch on a cache miss), Cloudflare
 *           Cache API (caches.default).
 * Does NOT: transform images (Cloudinary still does, from the URL), serve any
 *           other cloud than dfzpscjks, or accept anything but GET/HEAD.
 */
const ORIGIN = "https://res.cloudinary.com";
// Only our own cloud: an open proxy would let anyone spend our quota.
const ALLOWED_PATH = /^\/dfzpscjks\/image\/(upload|fetch)\//;
const ONE_YEAR = 31536000;
const ONE_DAY = 86400;

// f_auto picks AVIF/WebP/JPEG from the Accept header, and the Cache API
// ignores Vary: one cache entry per format bucket, never AVIF to a browser
// that did not ask for it.
function formatBucket(accept) {
  if (accept.includes("image/avif")) return "avif";
  if (accept.includes("image/webp")) return "webp";
  return "other";
}
const BUCKET_ACCEPT = {
  avif: "image/avif,image/webp,image/*,*/*;q=0.8",
  webp: "image/webp,image/*,*/*;q=0.8",
  other: "image/*,*/*;q=0.8",
};

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    const url = new URL(request.url);
    if (!ALLOWED_PATH.test(url.pathname)) {
      return new Response("Not found", { status: 404 });
    }
    const bucket = formatBucket(request.headers.get("Accept") || "");
    // Query strings are dropped: Cloudinary URLs carry everything in the path.
    const cacheKey = new Request(`${url.origin}${url.pathname}?fmt=${bucket}`, { method: "GET" });
    const cache = caches.default;
    const hit = await cache.match(cacheKey);
    if (hit) {
      const res = new Response(hit.body, hit);
      res.headers.set("X-Image-Cache", "HIT");
      return request.method === "HEAD" ? new Response(null, res) : res;
    }
    const upstream = await fetch(`${ORIGIN}${url.pathname}`, {
      headers: { Accept: BUCKET_ACCEPT[bucket] },
    });
    const res = new Response(upstream.body, upstream);
    res.headers.delete("Set-Cookie");
    res.headers.set("Access-Control-Allow-Origin", "*");
    res.headers.set("X-Image-Cache", "MISS");
    if (upstream.status === 200) {
      // Versioned URLs (/v123/) never change; unversioned ones may be replaced.
      const maxAge = /\/v\d+\//.test(url.pathname) ? ONE_YEAR : ONE_DAY * 7;
      res.headers.set("Cache-Control", `public, max-age=${maxAge}`);
      res.headers.set("Vary", "Accept");
      ctx.waitUntil(cache.put(cacheKey, res.clone()));
    } else {
      res.headers.set("Cache-Control", "no-store");
    }
    return request.method === "HEAD" ? new Response(null, res) : res;
  },
};
