// MEH-4190: the img.mehamakor.co.il Worker (infra/cloudflare/image-cache/worker.js)
// run against a fake R2 binding. It serves our R2 copy, sends a missing copy to
// Cloudinary with a 302 (never fetches or caches Cloudinary: AUP §4.2), and
// answers 404 to anything that is not a copy key.
import { describe, expect, it } from "vitest";
import worker from "../../infra/cloudflare/image-cache/worker.js";

const HOST = "https://img.mehamakor.co.il";
const PATH = "v1733/mehamakor/u/ab/cd.jpg";

function bucket(keys, { fail = false } = {}) {
  const seen = [];
  return {
    seen,
    IMAGES: {
      async get(key) {
        seen.push(key);
        if (fail) throw new Error("R2 down");
        if (!keys.includes(key)) return null;
        return {
          body: "webp-bytes",
          httpEtag: '"e1"',
          writeHttpMetadata: (h) => h.set("Content-Type", "image/webp"),
        };
      },
    },
  };
}

const call = (path, env, method = "GET") =>
  worker.fetch(new Request(`${HOST}${path}`, { method }), env);

describe("image-cache Worker (MEH-4190)", () => {
  it("serves an existing copy, immutable, as WebP", async () => {
    const env = bucket([`4x3/w640/${PATH}`]);
    const res = await call(`/4x3/w640/${PATH}`, env);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/webp");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    expect(await res.text()).toBe("webp-bytes");
  });

  // MEH-4190 (14/12): the og link-preview copy.
  it("a missing og copy goes to the exact transformation og:image used before", async () => {
    const res = await call(`/og/w1200/${PATH}`, bucket([]));
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(
      `https://res.cloudinary.com/dfzpscjks/image/upload/w_1200,h_630,c_fill,f_auto,q_auto/${PATH}`
    );
  });

  it("serves an existing og copy, and knows og only at w1200", async () => {
    const env = bucket([`og/w1200/${PATH}`]);
    expect((await call(`/og/w1200/${PATH}`, env)).status).toBe(200);
    expect((await call(`/og/w640/${PATH}`, bucket([]))).status).toBe(404);
  });

  it("answers HEAD with no body", async () => {
    const res = await call(`/o/w320/${PATH}`, bucket([`o/w320/${PATH}`]), "HEAD");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
  });

  it.each([
    ["o", "c_limit"],
    ["4x3", "c_fill,g_auto,ar_4:3"],
    ["16x10", "c_fill,g_auto,ar_16:10"],
    ["1x1", "c_fill,g_auto,ar_1:1"],
    ["16x9", "c_fill,g_auto,ar_16:9"],
  ])("redirects a missing %s copy to the same shape on Cloudinary", async (crop, tx) => {
    const res = await call(`/${crop}/w640/${PATH}`, bucket([]));
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(
      `https://res.cloudinary.com/dfzpscjks/image/upload/f_auto,q_auto,${tx},w_640/${PATH}`
    );
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });

  // MEH-4190 (26/12): a 1200-wide site photo asked for at w1920 went to
  // Cloudinary on every view and used up the plan's traffic.
  it.each(["16x9", "o"])("answers a missing %s w1920 with our w1200, for an hour only", async (crop) => {
    const res = await call(`/${crop}/w1920/${PATH}`, bucket([`${crop}/w1200/${PATH}`]));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=3600");
  });

  it("serves the real w1920 when it is there", async () => {
    const env = bucket([`16x9/w1920/${PATH}`, `16x9/w1200/${PATH}`]);
    const res = await call(`/16x9/w1920/${PATH}`, env);
    expect(res.headers.get("Cache-Control")).toContain("immutable");
    expect(env.seen).toEqual([`16x9/w1920/${PATH}`]);
  });

  it("a photo with no copy at all still goes to Cloudinary at w1920", async () => {
    const res = await call(`/16x9/w1920/${PATH}`, bucket([]));
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toContain("ar_16:9,w_1920/");
  });

  it("falls back to Cloudinary when R2 throws", async () => {
    const res = await call(`/o/w640/${PATH}`, bucket([], { fail: true }));
    expect(res.status).toBe(302);
  });

  it.each([
    ["the old proxy path", `/dfzpscjks/image/upload/f_auto/${PATH}`],
    ["a done marker", `/done/v1/${PATH}`],
    ["an unknown crop", `/3x2/w640/${PATH}`],
    ["an inherited property name", `/constructor/w640/${PATH}`],
    ["an upper-case crop", `/4X3/w640/${PATH}`],
    ["a width that is not stored", `/o/w800/${PATH}`],
    ["a path with ..", `/o/w640/v1733/../secret.jpg`],
    ["an encoded slash", `/o/w640/v1733/a%2fb.jpg`],
    ["a non-image extension", `/o/w640/v1733/a.html`],
    ["the bucket root", `/`],
  ])("404s %s without reading R2", async (_name, path) => {
    const env = bucket([`o/w640/${PATH}`]);
    const res = await call(path, env);
    expect(res.status).toBe(404);
    expect(env.seen).toEqual([]);
  });

  it("refuses a write method", async () => {
    const res = await call(`/o/w640/${PATH}`, bucket([]), "PUT");
    expect(res.status).toBe(405);
  });
});

// MEH-4837: photos of people. They exist only in R2.
describe("image-cache Worker, photos of people (MEH-4837)", () => {
  const OWNER = "0123456789abcdef0123";
  const ID = "0123456789abcdef0123456789abcdef";
  const photo = `people/reviews/${OWNER}/${ID}.jpg`;

  it.each([photo, `people/reviews/${OWNER}/${ID}-320.jpg`, `people/avatars/${OWNER}/${ID}.jpg`, `people/test/avatars/${OWNER}/${ID}.jpg`])(
    "serves %s for a day, not a year",
    async (key) => {
      const res = await call(`/${key}`, bucket([key]));
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("image/jpeg");
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(res.headers.get("Cache-Control")).toBe("public, max-age=86400");
    },
  );

  it("a deleted photo is a 404 that nobody caches, never a redirect", async () => {
    const res = await call(`/${photo}`, bucket([]));
    expect(res.status).toBe(404);
    expect(res.headers.get("Location")).toBeNull();
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("R2 down is a 503, never a redirect", async () => {
    const res = await call(`/${photo}`, bucket([], { fail: true }));
    expect(res.status).toBe(503);
    expect(res.headers.get("Location")).toBeNull();
  });

  it.each([
    `/people/reviews/${OWNER}/`,
    `/people/other/${OWNER}/${ID}.jpg`,
    `/people/reviews/${OWNER}/${ID}.html`,
    `/people/reviews/${OWNER}/${ID}-640.jpg`,
    `/people/reviews/${OWNER}/../${ID}.jpg`,
  ])("404s %s without reading R2", async (path) => {
    const env = bucket([photo]);
    expect((await call(path, env)).status).toBe(404);
    expect(env.seen).toEqual([]);
  });
});

// MEH-4225: new photos of businesses. They exist only in R2 too.
describe("image-cache Worker, new photos of businesses (MEH-4225)", () => {
  const PHOTO = `photos/${"b".repeat(20)}/${"4".repeat(32)}`;
  const YEAR = "public, max-age=31536000, immutable";

  it.each([
    [`${PHOTO}.jpg`, "image/jpeg"],
    [`${PHOTO}.png`, "image/png"],
    [`${PHOTO}/4x3-w640.webp`, "image/webp"],
    [`${PHOTO}/og.jpg`, "image/jpeg"],
    [`${PHOTO}/post.jpg`, "image/jpeg"],
    [`${PHOTO.replace("photos/", "photos/test/")}.jpg`, "image/jpeg"],
  ])("serves %s for a year, with its own type", async (key, type) => {
    const res = await call(`/${key}`, bucket([key]));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe(type);
    expect(res.headers.get("Cache-Control")).toBe(YEAR);
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it.each([".jpg", ".png"])("a size not made yet is the %s itself, and only for a minute", async (ext) => {
    const res = await call(`/${PHOTO}/4x3-w640.webp`, bucket([`${PHOTO}${ext}`]));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe(ext === ".jpg" ? "image/jpeg" : "image/png");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=60");
  });

  it("a photo with no w1920 gets its w1200, not the heavy original", async () => {
    const env = bucket([`${PHOTO}/16x9-w1200.webp`, `${PHOTO}.jpg`]);
    await call(`/${PHOTO}/16x9-w1920.webp`, env);
    expect(env.seen.at(-1)).toBe(`${PHOTO}/16x9-w1200.webp`);
  });

  it("a deleted photo is a 404 that nobody caches, never a redirect", async () => {
    const res = await call(`/${PHOTO}/4x3-w640.webp`, bucket([`deleted/${PHOTO}.jpg`]));
    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("R2 down is a 503 that nobody caches", async () => {
    const res = await call(`/${PHOTO}.jpg`, bucket([], { fail: true }));
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each([`deleted/${PHOTO}.jpg`, `${PHOTO}/done`, `${PHOTO}/4x3-w999.webp`, `${PHOTO}.html`, `${PHOTO}`])(
    "never reads the bucket for /%s",
    async (key) => {
      const env = bucket([key]);
      expect((await call(`/${key}`, env)).status).toBe(404);
      expect(env.seen).toEqual([]);
    }
  );
});
