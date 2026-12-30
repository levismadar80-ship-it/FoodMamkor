/**
 * Module:   image-cache worker (img.mehamakor.co.il)
 * Purpose:  Serve Mehamakor's images from our own copies in Cloudflare R2
 *           (bucket mehamakor-images), so Cloudinary stops serving each view,
 *           and the map's background tiles from the packs beside them.
 * Touches:  R2 binding IMAGES (read only). No edge cache: every view is one
 *           R2 read (class B, 10M a month free), so a copy deleted with its
 *           original (backend/app/cloudinary_utils.py destroy_image) stops
 *           being served at once. Browsers still cache for a year. Map tiles
 *           do go through the edge cache: nobody deletes one, and a new drawing
 *           gets a new version in its address.
 * Does NOT: fetch from Cloudinary or cache Cloudinary's responses. Cloudinary's
 *           AUP §4.2 forbids a cache in front of it on the Free plan (MEH-4190),
 *           so a copy that is not in R2 yet is a 302 to Cloudinary, and the
 *           browser loads it from Cloudinary directly. A missing w1920 is
 *           not: the w1200 copy of the same picture is served instead. Copies
 *           are written by backend/app/services/image_mirror.py.
 * Key:      /<crop>/w<width>/<path after /upload/>  →  same R2 key, where crop is
 *           o | 4x3 | 16x10 | 1x1 | 16x9, or og (the 1200x630 JPEG link
 *           preview, w1200 only). frontend/lib/cloudinary.js builds it.
 *           /tiles/<version>/<he|en>/<z>/<x>/<y>.webp  →  one entry inside
 *           tiles/<version>/<he|en>/<z>/<x>>6>_<y>>6>.bin, written by
 *           scripts/map-tiles/pack.mjs. frontend/lib/basemap.js builds it.
 *           /people/<reviews|avatars|owners|praise|orders|consent>/<20 hex>/<32 hex>[-320].jpg  →  the same
 *           R2 key: a photo of a person, or a screenshot of what one wrote. It exists nowhere else, so a missing
 *           one is a 404. Staging's photos are under /people/test/. Written by backend/app/services/people_photos.py.
 *           /photos/<20 hex>/<32 hex>.<jpg|png>  →  a new photo of a business, and
 *           /photos/<20 hex>/<32 hex>/<crop>-w<width>.webp | og.jpg | post.jpg  →  one size of it. A size not
 *           rendered yet is answered with the photo itself. Staging's are under /photos/test/. Written by
 *           backend/app/services/business_photos.py. Nothing under deleted/ is ever served.
 * History:  MEH-4190 (02/12 a Cloudinary proxy, never used by the site; 03/12
 *           replaced by this R2 reader; 14/12 the og crop); MEH-953 (map tiles);
 *           MEH-4837, MEH-4839 (photos of people); 26/12 a missing w1920 is
 *           answered with our w1200; MEH-4225 (new photos of businesses).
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

// Only sources wider than 1200 have a w1920 copy (_widths_for in
// image_mirror.py). One site photo asked for it from a 1200 source, and every
// view of four public pages went to Cloudinary for three days (26/12/2026).
const NARROWER = { 1920: "1200" };
const ONE_HOUR = 3600;

/** The copy asked for, or the narrower one of the same picture, or null. */
async function findCopy(k, env) {
  const obj = await env.IMAGES.get(`${k.crop}/w${k.width}/${k.rest}`);
  if (obj) return { obj, exact: true };
  const width = NARROWER[k.width];
  const near = width && (await env.IMAGES.get(`${k.crop}/w${width}/${k.rest}`));
  return near ? { obj: near, exact: false } : null;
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

// A pack holds 64x64 tiles: 4096 entries of offset + length (u32, little
// endian), then the images. Length 0 = nothing drawn there.
const TILE = /^\/tiles\/(v\d+)\/(he|en)\/(\d{1,2})\/(\d{1,6})\/(\d{1,6})\.webp$/;
const PACK = 64;
const ENTRY = 8;
const ZOOMS = { first: 5, last: 15 };
// A 1x1 WebP in the map's land colour (#f6f2ea, scripts/map-tiles/style.json):
// past the drawn area the map stays plain, where a 404 would make the site
// switch to its other map.
const BLANK = "UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAdQ+dpXvf+BiOh/AAA=";
const blank = () => Uint8Array.from(atob(BLANK), (c) => c.charCodeAt(0));

/** The image, or null when this version is not uploaded (yet). */
async function tile([, version, lang, z, x, y], env) {
  // Uploaded last, one pack per line. Asked first: during an upload every tile
  // is a 404, so no map is half ours. A pack that is listed and not there is a
  // failed upload, never "nothing drawn here", which would be cached for a year.
  const ready = await env.IMAGES.get(`tiles/${version}/ready.txt`);
  if (!ready) return null;
  const pack = `${lang}/${Number(z)}/${x >> 6}_${y >> 6}.bin`;
  if (!(await ready.text()).split("\n").includes(pack)) return blank();
  const read = async (offset, length) => {
    const part = await env.IMAGES.get(`tiles/${version}/${pack}`, { range: { offset, length } });
    if (!part) throw new Error(`${pack} is listed but missing`);
    return part.arrayBuffer();
  };
  const slot = (y % PACK) * PACK + (x % PACK);
  const entry = new DataView(await read(slot * ENTRY, ENTRY));
  const length = entry.getUint32(4, true);
  return length ? read(entry.getUint32(0, true), length) : blank();
}

function tileKey(pathname) {
  const m = TILE.exec(pathname);
  if (!m) return null;
  const [z, x, y] = m.slice(3).map(Number);
  return z >= ZOOMS.first && z <= ZOOMS.last && x < 2 ** z && y < 2 ** z ? m : null;
}

async function serveTile(request, key, env, ctx) {
  const cache = globalThis.caches?.default;
  const url = new URL(request.url);
  const id = new Request(url.origin + url.pathname);
  const hit = await cache?.match(id);
  if (hit) return request.method === "HEAD" ? new Response(null, hit) : hit;
  let bytes;
  try {
    bytes = await tile(key, env);
  } catch {
    return new Response("Storage error", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  if (!bytes) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  const headers = {
    "Content-Type": "image/webp",
    "Cache-Control": `public, max-age=${ONE_YEAR}, immutable`,
    "Access-Control-Allow-Origin": "*",
  };
  if (cache) ctx?.waitUntil(cache.put(id, new Response(bytes, { headers })));
  return new Response(request.method === "HEAD" ? null : bytes, { headers });
}

// A photo of a person. A day in the browser, not a year: she can delete it.
const PERSON = /^\/(people\/(?:test\/)?(?:reviews|avatars|owners|praise|orders|consent)\/[0-9a-f]{20}\/[0-9a-f]{32}(?:-320)?\.jpg)$/;
const ONE_DAY = 86400;

async function servePerson(request, key, env) {
  let obj;
  try {
    obj = await env.IMAGES.get(key);
  } catch {
    return new Response("Storage error", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  // DO NOT redirect to Cloudinary here: these photos are never there (MEH-4837).
  if (!obj) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(request.method === "HEAD" ? null : obj.body, {
    headers: {
      "Content-Type": "image/jpeg",
      "X-Content-Type-Options": "nosniff",
      ETag: obj.httpEtag,
      "Cache-Control": `public, max-age=${ONE_DAY}`,
      "Access-Control-Allow-Origin": "*",
    },
  });
}

// A new photo of a business (MEH-4225), or one size of it.
const PHOTO = /^\/(photos\/(?:test\/)?[0-9a-f]{20}\/[0-9a-f]{32})(\.jpg|\.png|\/(?:(?:o|4x3|16x10|1x1|16x9)-w(?:320|640|1200|1920)\.webp|og\.jpg|post\.jpg))$/;
const PHOTO_TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

async function servePhoto(request, [, id, name], env) {
  let key = id + name;
  let obj;
  try {
    obj = await env.IMAGES.get(key);
    // A photo up to 1200 wide has no w1920. Then the photo itself, while its
    // sizes are being made: right after an upload.
    const next = name.startsWith("/") ? [name.replace("-w1920.", "-w1200."), ".jpg", ".png"] : [];
    for (const other of next) {
      if (obj) break;
      key = id + other;
      obj = await env.IMAGES.get(key);
    }
  } catch {
    return new Response("Storage error", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  // DO NOT redirect to Cloudinary here: these photos are never there.
  if (!obj) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(request.method === "HEAD" ? null : obj.body, {
    headers: {
      "Content-Type": PHOTO_TYPES[key.slice(key.lastIndexOf(".") + 1)],
      "X-Content-Type-Options": "nosniff",
      ETag: obj.httpEtag,
      "Cache-Control": key === id + name ? `public, max-age=${ONE_YEAR}, immutable` : "public, max-age=60",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    const { pathname } = new URL(request.url);
    const asTile = tileKey(pathname);
    if (asTile) return serveTile(request, asTile, env, ctx);
    const person = PERSON.exec(pathname);
    if (person) return servePerson(request, person[1], env);
    const photo = PHOTO.exec(pathname);
    if (photo) return servePhoto(request, photo, env);
    const k = parse(pathname);
    if (!k) {
      return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    let found;
    try {
      found = await findCopy(k, env);
    } catch {
      return fallback(k); // R2 down: Cloudinary still shows the image
    }
    if (!found) return fallback(k);
    const { obj, exact } = found;
    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    headers.set("ETag", obj.httpEtag);
    // The key carries the Cloudinary version, so the bytes never change. A
    // narrower stand-in is kept an hour only: the wide copy may still land.
    headers.set("Cache-Control", exact ? `public, max-age=${ONE_YEAR}, immutable` : `public, max-age=${ONE_HOUR}`);
    headers.set("Access-Control-Allow-Origin", "*");
    return new Response(request.method === "HEAD" ? null : obj.body, { headers });
  },
};
