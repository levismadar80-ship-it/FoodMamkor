import { test, expect, type Page } from "@playwright/test";
import { isCloudinaryUrl, R2_IMAGE_HOST } from "../../lib/cloudinary";
import {
  ATTEMPTS,
  clearImageCache,
  imageRouteStats,
  serveImagesFromCache,
  warmImages,
  type ImageFetcher,
} from "./image-cache";
import { HERO_URLS } from "./hero-urls";

/**
 * The VRT image cache (image-cache.ts) answers both image hosts from memory.
 *
 * WHY. parity.spec.ts loaded the home hero from the real img.mehamakor.co.il,
 * and one stalled answer held page.goto("/") past 30 s (PR #6759). The cache
 * fetches in Node, with retries, and the page never waits on the network.
 *
 * HOW. No app server: the page is set from a string, and a fake fetcher stands
 * in for the network, answering a 3×3 PNG. An image the page got from the cache
 * is 3 wide; one that went to the network instead is 0 (blocked or broken) or a
 * real photo. Control: a 1×1 data: image no route touches reports 1, so a dead
 * width reading cannot pass as «served».
 *
 * The URLs are made up on purpose: the cache is per worker, and a hero URL
 * cached here with fake bytes would reach a parity shot in the same worker.
 */

const THREE_BY_THREE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAYAAABWKLW/AAAADElEQVR4nGNgIAoAAAAnAAHKRxGqAAAAAElFTkSuQmCC",
  "base64",
);
const ONE_BY_ONE =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

const R2 = "https://img.mehamakor.co.il/16x9/w1920/v1/image-cache-guard/r2.jpg";
const CLOUDINARY = "https://res.cloudinary.com/dfzpscjks/image/upload/v1/image-cache-guard/cl.jpg";

/** A fake network: counts calls per URL; `failFirst` calls of each URL time out. */
function fakeNetwork(failFirst = 0): { fetcher: ImageFetcher; calls: Map<string, number> } {
  const calls = new Map<string, number>();
  const fetcher: ImageFetcher = async (url) => {
    const n = (calls.get(url) ?? 0) + 1;
    calls.set(url, n);
    if (n <= failFirst) throw new Error("The operation was aborted due to timeout");
    return { status: 200, contentType: "image/png", body: THREE_BY_THREE };
  };
  return { fetcher, calls };
}

async function widths(page: Page): Promise<Record<string, number>> {
  const imgs = Object.entries({ control: ONE_BY_ONE, r2: R2, cloudinary: CLOUDINARY })
    .map(([id, src]) => `<img id="${id}" src="${src}">`)
    .join("");
  await page.setContent(`<!doctype html><html><body>${imgs}</body></html>`, { timeout: 10_000 });
  return page.evaluate(() => Object.fromEntries([...document.images].map((img) => [img.id, img.naturalWidth])));
}

test.describe("VRT image cache", () => {
  test.beforeEach(({ browserName: _ }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move
    test.skip(info.project.name !== "desktop", "no app server and no viewport in play; one project is enough");
    clearImageCache();
  });

  test.afterEach(() => clearImageCache());

  test("every hero URL the home page can ask for is on a routed host", () => {
    console.log(`[image-cache] HERO_URLS: ${HERO_URLS.join(" ")}`);
    expect(HERO_URLS.length).toBeGreaterThan(0);
    for (const url of HERO_URLS) {
      expect(isCloudinaryUrl(url) || url.startsWith(`${R2_IMAGE_HOST}/`), url).toBe(true);
    }
  });

  test("both hosts are answered from the cache, once per URL", async ({ page, context }) => {
    const { fetcher, calls } = fakeNetwork();
    await serveImagesFromCache(page, fetcher);
    const first = await widths(page);
    expect(first.control, "control: an unrouted data: image keeps its own width").toBe(1);
    expect(first.r2, "R2 copy must come from the cache (3×3)").toBe(3);
    expect(first.cloudinary, "Cloudinary image must come from the cache (3×3)").toBe(3);
    expect(imageRouteStats(page).served.sort()).toEqual([CLOUDINARY, R2].sort());

    // A second page in the same worker gets the same bytes with no new fetch.
    const second = await context.newPage();
    await serveImagesFromCache(second, fetcher);
    expect((await widths(second)).r2).toBe(3);
    expect(Object.fromEntries(calls)).toEqual({ [R2]: 1, [CLOUDINARY]: 1 });
  });

  test("a resized photo of the app's own server is answered with its source", async ({ page }) => {
    const { fetcher, calls } = fakeNetwork();
    const path = `/_next/image?url=${encodeURIComponent(R2)}&w=1080&q=75`;
    await serveImagesFromCache(page, fetcher, { [path]: R2 });
    await page.setContent(`<!doctype html><img id="own" src="http://localhost:3000${path.replace(/&/g, "&amp;")}">`);
    expect(await page.evaluate(() => document.images[0].naturalWidth)).toBe(3);
    expect(imageRouteStats(page).served).toEqual([R2]);
    expect(Object.fromEntries(calls)).toEqual({ [R2]: 1 });
  });

  test("an attempt that times out is retried, and the page still loads", async ({ page }) => {
    const { fetcher, calls } = fakeNetwork(ATTEMPTS - 1);
    await serveImagesFromCache(page, fetcher);
    expect((await widths(page)).r2).toBe(3);
    expect(calls.get(R2)).toBe(ATTEMPTS);
  });

  test("an image the host never gives is reported, not hung on", async ({ page }) => {
    const { fetcher } = fakeNetwork(ATTEMPTS);
    await serveImagesFromCache(page, fetcher);
    expect((await widths(page)).r2, "nothing to draw").toBe(0);
    const failed = imageRouteStats(page).failed;
    expect(failed.filter((msg) => msg.includes(R2))).toHaveLength(1);
  });

  test("a warmed photo that answers 4xx fails the warm-up", async () => {
    const fetcher: ImageFetcher = async () => ({ status: 404, contentType: "text/plain", body: Buffer.from("no") });
    await expect(warmImages([R2], fetcher)).rejects.toThrow(`${R2} answered HTTP 404`);
  });

  test("a host that never answers fails warmImages with the URL", async () => {
    const { fetcher, calls } = fakeNetwork(ATTEMPTS);
    await expect(warmImages([R2], fetcher)).rejects.toThrow(R2);
    expect(calls.get(R2)).toBe(ATTEMPTS);
    // Not cached: the next ask fetches again.
    await expect(warmImages([R2], fakeNetwork().fetcher)).resolves.toBeUndefined();
  });
});
