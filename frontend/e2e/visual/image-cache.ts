/**
 * Module:   image-cache
 * Purpose:  Serve the image hosts' bytes to the VRT pages from memory, so
 *           page.goto's `load` never waits on the real image servers.
 * Touches:  page.route() for res.cloudinary.com and img.mehamakor.co.il (the
 *           R2 copies, MEH-4190). No DOM, no app code.
 * Does NOT: replace the pixels. Unlike flows/_cloudinary-stub (a 1×1
 *           placeholder), every answer is the real image, byte for byte, so
 *           the baselines (the home hero is unmasked) stay valid.
 *
 * WHY. parity.spec.ts imports `test` from @playwright/test, not from the flows
 * stub, so the browser fetched the hero photo the home page preloads from the
 * real img.mehamakor.co.il, and `load` waits for it. One stalled answer held
 * page.goto("/") past its 30 s timeout (PR #6759, run 50078371771: 31.1 s,
 * then 2.3 s on retry). Same mechanism as MEH-4708 (spec 69, staging run
 * 49671511906).
 *
 * HOW. Node fetches each image once per worker, outside the page, with a
 * bounded attempt (ATTEMPT_MS) and retries (ATTEMPTS); the page gets it from
 * the route with no network in between. `warmImages` fetches the hero photo
 * before the first navigation, so a slow image server costs a retry in Node,
 * not the navigation's timeout. A host that never answers fails the test with
 * the URL instead of a timeout on goto.
 *
 * Why not a committed copy of the photo: the cloud sandbox where this was
 * written cannot reach img.mehamakor.co.il (proxy 403), so it could not take
 * the real bytes, and a re-encoded copy would move the baseline pixels.
 * Fetching the same URL the page asks for keeps the bytes identical by
 * construction, and keeps working when the hero photo changes.
 */
import type { Page, Route } from "@playwright/test";
// REUSES: lib/cloudinary.js — the host match the app itself uses.
import { isCloudinaryUrl, R2_IMAGE_HOST } from "../../lib/cloudinary";

type ImageAnswer = { status: number; contentType: string; body: Buffer };
/** Request headers the browser sent (or the Chromium defaults when warming). */
type ImageHeaders = { accept: string; "user-agent"?: string };
/** One attempt at one URL; must give up when `signal` aborts. */
export type ImageFetcher = (url: string, headers: ImageHeaders, signal: AbortSignal) => Promise<ImageAnswer>;

const ATTEMPT_MS = 10_000;
export const ATTEMPTS = 3;

// Chromium's Accept for <img>/CSS images. A missing R2 copy is a 302 to
// Cloudinary's f_auto, which picks the format from this header.
const CHROMIUM_IMAGE_ACCEPT = "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8";

// Answers worth another attempt: a server error, a timeout, a rate limit, or a
// refusal a CDN can give a burst of requests from one runner.
const RETRY_STATUSES = new Set([403, 408, 425, 429]);

const defaultFetcher: ImageFetcher = async (url, headers, signal) => {
  // Node's fetch does not use HTTPS_PROXY: behind a proxy it fails here, with the URL.
  const res = await fetch(url, { headers, signal, redirect: "follow" });
  return {
    status: res.status,
    contentType: res.headers.get("content-type") || "application/octet-stream",
    body: Buffer.from(await res.arrayBuffer()),
  };
};

// Per worker process: one fetch per URL and Accept, shared by every test.
const cache = new Map<string, Promise<ImageAnswer>>();

/** Test hook: forget every cached answer (the guard spec starts clean). */
export function clearImageCache(): void {
  cache.clear();
}

async function fetchWithRetries(url: string, headers: ImageHeaders, fetcher: ImageFetcher): Promise<ImageAnswer> {
  const errors: string[] = [];
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      const answer = await fetcher(url, headers, AbortSignal.timeout(ATTEMPT_MS));
      // Any other 4xx is the server's answer (the page would get it too): keep it.
      if (answer.status < 500 && !RETRY_STATUSES.has(answer.status)) return answer;
      errors.push(`attempt ${attempt}: HTTP ${answer.status}`);
    } catch (err) {
      errors.push(`attempt ${attempt}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw new Error(`[image-cache] ${url} did not answer in ${ATTEMPTS} attempts of ${ATTEMPT_MS} ms: ${errors.join("; ")}`);
}

function getImage(url: string, headers: ImageHeaders, fetcher: ImageFetcher = defaultFetcher): Promise<ImageAnswer> {
  // An R2 copy is one stored WebP whatever the Accept, so the warmed entry and
  // the page's request share a key. Cloudinary's f_auto answers by Accept.
  const key = url.startsWith(`${R2_IMAGE_HOST}/`) ? url : `${headers.accept}\n${url}`;
  let pending = cache.get(key);
  if (!pending) {
    const mine = fetchWithRetries(url, headers, fetcher);
    // A failure is not cached: the next test asks again.
    mine.catch(() => {
      if (cache.get(key) === mine) cache.delete(key);
    });
    cache.set(key, mine);
    pending = mine;
  }
  return pending;
}

/**
 * Fetch `urls` before the first navigation. Throws, naming the URL, when one
 * never answers or answers with anything but a 2xx (a warmed photo must be a photo).
 */
export async function warmImages(urls: string[], fetcher: ImageFetcher = defaultFetcher): Promise<void> {
  await Promise.all(
    urls.map(async (url) => {
      const answer = await getImage(url, { accept: CHROMIUM_IMAGE_ACCEPT }, fetcher);
      if (answer.status < 200 || answer.status > 299) {
        throw new Error(`[image-cache] ${url} answered HTTP ${answer.status} when warmed`);
      }
    }),
  );
}

/** What the routes did on one page: answered from memory, or could not. */
export type ImageRouteStats = { served: string[]; failed: string[] };
const stats = new WeakMap<Page, ImageRouteStats>();

export function imageRouteStats(page: Page): ImageRouteStats {
  return stats.get(page) ?? { served: [], failed: [] };
}

/**
 * Route both image hosts on `page` to the per-worker cache. `resized` maps a
 * /_next/image path of the app to the photo it is made from: the page gets that
 * photo, so the app's server does not fetch it during the navigation.
 */
export async function serveImagesFromCache(
  page: Page,
  fetcher: ImageFetcher = defaultFetcher,
  resized: Record<string, string> = {},
): Promise<void> {
  const mine: ImageRouteStats = { served: [], failed: [] };
  stats.set(page, mine);
  const handler = async (route: Route): Promise<void> => {
    const request = route.request();
    const asked = new URL(request.url());
    const url = resized[asked.pathname + asked.search] ?? request.url();
    if (!isCloudinaryUrl(url) && !url.startsWith(`${R2_IMAGE_HOST}/`)) {
      await route.continue();
      return;
    }
    try {
      const sent = request.headers();
      const headers: ImageHeaders = { accept: sent["accept"] || CHROMIUM_IMAGE_ACCEPT };
      if (sent["user-agent"]) headers["user-agent"] = sent["user-agent"];
      const answer = await getImage(url, headers, fetcher);
      await route.fulfill({ status: answer.status, contentType: answer.contentType, body: answer.body });
      mine.served.push(url);
    } catch (err) {
      mine.failed.push(err instanceof Error ? err.message : String(err));
      await route.abort("failed");
    }
  };
  await page.route("**/res.cloudinary.com/**", handler);
  await page.route(`${R2_IMAGE_HOST.replace(/^https:\/\//, "**/")}/**`, handler);
  if (Object.keys(resized).length > 0) {
    await page.route((url) => url.pathname + url.search in resized, handler);
  }
}
