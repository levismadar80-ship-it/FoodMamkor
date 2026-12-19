/**
 * Module:   image-cache worker (img.mehamakor.co.il)
 * Purpose:  Serve Mehamakor's images from our own copies in Cloudflare R2
 *           (bucket mehamakor-images), so Cloudinary stops serving each view.
 * Touches:  R2 binding IMAGES (read only). No edge cache: every view is one
 *           R2 read (class B, 10M a month free), so a copy deleted with its
 *           original (backend/app/cloudinary_utils.py destroy_image) stops
 *           being served at once. Browsers still cache for a year.
 * Does NOT: fetch from Cloudinary or cache Cloudinary's responses. Cloudinary's
 *           AUP §4.2 forbids a cache in front of it on the Free plan (MEH-4190),
 *           so a copy that is not in R2 yet is a 302 to Cloudinary, and the
 *           browser loads it from Cloudinary directly. Copies are written by
 *           backend/app/services/image_mirror.py.
 * Key:      /<crop>/w<width>/<path after /upload/>  →  same R2 key, where crop is
 *           o | 4x3 | 16x10 | 1x1 | 16x9, or og (the 1200x630 JPEG link
 *           preview, w1200 only). frontend/lib/cloudinary.js builds it.
 * History:  MEH-4190 (02/12 a Cloudinary proxy, never used by the site; 03/12
 *           replaced by this R2 reader; 14/12 the og crop).
 */
const CLOUD = "dfzpscjks";
const CLOUDINARY = `https://res.cloudinary.com/${CLOUD}/image/upload`;
const ONE_YEAR = 31536000;

// crop name → the Cloudinary transformation that gives the same shape, for
// the fallback redirect. Must match MIRROR_RATIOS in image_mirror.py.
const CROPS = {
  o: "c_limit",
  "4x3": "c_fill,g_auto,ar_4:3",
  "16x10": "c_fill,g_auto,ar_16:10",
  "1x1": "c_fill,g_auto,ar_1:1",
  "16x9": "c_fill,g_auto,ar_16:9",
  og: null, // its own fallback below
};
// The og fallback is the exact transformation the site used for og:image
// before (frontend/lib/seo.js ogImage), so Cloudinary serves the derived
// image it already made and counts no new transformation.
const OG_FALLBACK = "w_1200,h_630,c_fill,f_auto,q_auto";
const WIDTHS = new Set(["320", "640", "1200", "1920"]);
// The path after /upload/: a version, then folders and a file name of safe
// characters only. Nothing else is ever looked up.
const KEY = /^\/([a-z0-9]+)\/w(\d+)\/(v\d+\/[A-Za-z0-9_\-/.]+\.(?:[Jj][Pp][Ee]?[Gg]|[Pp][Nn][Gg]|[Ww][Ee][Bb][Pp]|[Gg][Ii][Ff]|[Hh][Ee][Ii][CcFf]|[Aa][Vv][Ii][Ff]))$/;

function parse(pathname) {
  const m = KEY.exec(pathname);
  if (!m || !Object.hasOwn(CROPS, m[1]) || !WIDTHS.has(m[2]) || m[3].includes("..") || m[3].includes("//")) return null;
  if (m[1] === "og" && m[2] !== "1200") return null;
  return { crop: m[1], width: m[2], rest: m[3] };
}

function fallback(k) {
  const tx = k.crop === "og" ? OG_FALLBACK : `f_auto,q_auto,${CROPS[k.crop]},w_${k.width}`;
  return new Response(null, {
    status: 302,
    // no-store: once the copy lands, the next request must reach R2.
    headers: {
      Location: `${CLOUDINARY}/${tx}/${k.rest}`,
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

export default {
  async fetch(request, env) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    const k = parse(new URL(request.url).pathname);
    if (!k) {
      return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    let obj;
    try {
      obj = await env.IMAGES.get(`${k.crop}/w${k.width}/${k.rest}`);
    } catch {
      return fallback(k); // R2 down: Cloudinary still shows the image
    }
    if (!obj) return fallback(k);
    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    headers.set("ETag", obj.httpEtag);
    // The key carries the Cloudinary version, so the bytes never change.
    headers.set("Cache-Control", `public, max-age=${ONE_YEAR}, immutable`);
    headers.set("Access-Control-Allow-Origin", "*");
    return new Response(request.method === "HEAD" ? null : obj.body, { headers });
  },
};
