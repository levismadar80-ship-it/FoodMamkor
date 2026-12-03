/**
 * Module:   image-cache worker (img.mehamakor.co.il)
 * Purpose:  Cache Mehamakor's Cloudinary images at Cloudflare, so Cloudinary
 *           serves (and bills bandwidth for) each image once per cache, not
 *           once per visitor (MEH-4189 follow-up, 02/12/2026).
 * Touches:  res.cloudinary.com (origin fetch on a miss). Caching is Workers
 *           Cache (wrangler.jsonc "cache": { "enabled": true }), which sits in
 *           front of this Worker and stores what it returns.
 * Does NOT: transform images (Cloudinary still does, from the URL), serve any
 *           other cloud than dfzpscjks, or accept anything but GET/HEAD.
 * Why not caches.default / fetch cf.cacheEverything: res.cloudinary.com is
 *           itself on Cloudflare, so a fetch to it reads through Cloudinary's
 *           zone cache and rules, not ours (measured 03/12: no HIT either way).
 */
const ORIGIN = "https://res.cloudinary.com";
// Only our own cloud: an open proxy would let anyone spend our quota.
const ALLOWED_PATH = /^\/dfzpscjks\/image\/(upload|fetch)\//;
const ONE_YEAR = 31536000;
const ONE_DAY = 86400;

// f_auto picks AVIF/WebP/JPEG from the Accept header. Workers Cache keeps one
// variant per Accept value (Vary: Accept below), so a browser never gets a
// format it did not ask for.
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
  async fetch(request) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    const url = new URL(request.url);
    if (!ALLOWED_PATH.test(url.pathname)) {
      return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    const bucket = formatBucket(request.headers.get("Accept") || "");
    // Query strings from the visitor are dropped: Cloudinary URLs carry
    // everything in the path.
    const upstream = await fetch(`${ORIGIN}${url.pathname}`, {
      headers: { Accept: BUCKET_ACCEPT[bucket] },
    });
    const res = new Response(upstream.body, upstream);
    res.headers.delete("Set-Cookie");
    // Cloudinary sends CDN-Cache-Control: no-store, s-maxage=0, which tells
    // Cloudflare's cache not to store the image (cf-cache-status: BYPASS,
    // measured 03/12). Our Cache-Control below is the only caching rule.
    res.headers.delete("CDN-Cache-Control");
    res.headers.delete("Cloudflare-CDN-Cache-Control");
    res.headers.set("Access-Control-Allow-Origin", "*");
    // Cloudinary sends Vary: Accept,User-Agent,Save-Data; User-Agent would
    // split the cache per browser build. Accept alone decides the format.
    res.headers.set("Vary", "Accept");
    if (upstream.status === 200) {
      // Versioned URLs (/v123/) never change; unversioned ones may be replaced.
      const maxAge = /\/v\d+\//.test(url.pathname) ? ONE_YEAR : ONE_DAY * 7;
      res.headers.set("Cache-Control", `public, max-age=${maxAge}`);
    } else {
      res.headers.set("Cache-Control", "no-store");
    }
    return request.method === "HEAD" ? new Response(null, res) : res;
  },
};
