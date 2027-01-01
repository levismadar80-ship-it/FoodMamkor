import { test, expect, type APIRequestContext } from "@playwright/test";
import { stableCatalog } from "./_stable-catalog";
import { producerPath } from "../../lib/producer-path.js";
import { isSlugShaped } from "../../lib/slug.js";
import staticRoutes from "../../lib/static-routes.json";
import { readList } from "./_list-read";
import { LOCAL_BACKEND } from "./_delivery-days-shared";

/**
 * MEH-3987 — the page's own content is in the HTML the server sends.
 *
 * Under Next `cacheComponents` a client component that reads the clock
 * (`new Date()`, `Date.now()`) while a page is prerendered is left out of the
 * server HTML and drawn in the browser only, together with everything inside
 * the same Suspense boundary. With `loading.js` above the page that boundary
 * is the whole page: the home page was sent with a loader in <main> and no
 * heading and no business card. A browser hides it (the content appears after
 * hydration), so every browser spec stayed green; a crawler, a link preview
 * and a slow phone before hydration got an empty page.
 *
 * No browser here on purpose: the raw response IS the server's answer.
 *
 * `request` is Playwright's own, not the Cloudinary stub's `test`: nothing
 * here loads an image.
 *
 * Shown failing: against a build of this branch before the fix (30/11) `/`
 * answered 200 with 0 `<h1` and 0 `producer-card`; `/events` with 0 `<h1`.
 * After it: 1 and 8, and 1. Production (before `cacheComponents`) has the
 * heading too, so the old tree passes and only the regression fails.
 *
 * A component that needs "now" while rendering takes it from `useNow()` or
 * `useIsraelToday()` (lib/use-israel-today.js), never from the clock.
 *
 * MEH-2109: in the HTML is not enough. When a Suspense boundary has a
 * fallback (a route `loading.js`), React sends a finished page larger than
 * its chunk size as a `<div hidden id="S:N">` segment after the fallback, and
 * a reader without JavaScript (an AI assistant, a link preview) sees only the
 * loader. So each needle must come before the first hidden segment.
 * Shown failing (03/12, local build): with the root `loading.js` restored,
 * `/`, `/events`, `/experiences`, `/group-buys` and `/about` all failed here
 * (`/`: `<h1` at 143978, first hidden segment at 35014) while the old
 * `includes` check still passed them; without it, all five pass.
 */
// The first outlined segment; everything after it is invisible without JS.
const HIDDEN_SEGMENT = /<div hidden id="S:/;

function visibleIndex(html: string, needle: string): { at: number; hiddenFrom: number } {
  const hidden = html.search(HIDDEN_SEGMENT);
  return { at: html.indexOf(needle), hiddenFrom: hidden === -1 ? Number.POSITIVE_INFINITY : hidden };
}

function expectVisible(html: string, needle: string, path: string) {
  const { at, hiddenFrom } = visibleIndex(html, needle);
  expect(at >= 0, `${needle} in the server HTML of ${path}`).toBe(true);
  expect(at < hiddenFrom, `${needle} of ${path} is before any hidden Suspense segment (at ${at}, hidden from ${hiddenFrom})`).toBe(true);
}
// A page's content depends on what the backend holds: `/group-buys` passed
// against a backend with no open group and failed in CI (run 46545753536),
// where the seed has one and its card read the clock. So the list also takes
// one live business and one event from the public feeds, when there is one; which were found is written to the report.
const OPEN_GROUP_BUYS_FEED = "/api/group-buys?status=open";

async function openGroupBuyProducerPath(request: APIRequestContext, id: string): Promise<string> {
  // This assertion covers the BUSINESS PAGE's SSR, not the UUID alias.
  // On fail-open middleware, the alias can stream NEXT_REDIRECT in a 200
  // document, which APIRequestContext cannot navigate like a browser.
  const fresh = await request.get(`/api/producers/${encodeURIComponent(id)}`);
  expect(fresh.status(), "control: the group buy's producer is readable").toBe(200);
  const producer: { id?: string; slug?: string | null } = await fresh.json();
  expect(producer.id, "control: producer belongs to the first open group buy").toBe(id);
  const slug = typeof producer.slug === "string" && isSlugShaped(producer.slug) &&
    !staticRoutes.routes.includes(producer.slug.toLowerCase()) ? encodeURIComponent(producer.slug) : null;
  return producerPath({ id, slug })!;
}

const LIVE = [
  { feed: "/api/producers?limit=5", path: (r: { slug?: string; id: string }) => (r.slug ? `/${r.slug}` : `/producer/${r.id}`) },
  // MEH-4100: the group's own page. Until then it drew its heading after a
  // fetch in the browser (run 46550891400).
  { feed: OPEN_GROUP_BUYS_FEED, path: (r: { id: string | number }) => `/group-buys/${r.id}` },
  { feed: "/api/events/upcoming?limit=1", path: (r: { id: string | number }) => `/events/${r.id}` },
  // A business that has an open group buy: its page draws the group-buy row
  // from server data, and that row once read the clock (round-2 review).
  { feed: OPEN_GROUP_BUYS_FEED, path: null },
];

const PAGES = [
  { path: "/", needs: ["<h1", 'data-testid="producer-card"'] },
  { path: "/en", needs: ["<h1", 'data-testid="producer-card"'] },
  { path: "/events", needs: ["<h1"] },
  { path: "/experiences", needs: ["<h1"] },
  { path: "/group-buys", needs: ["<h1"] },
  { path: "/about", needs: ["<h1"] },
];

test.describe("MEH-3987 page content comes in the server HTML", () => {
  for (const { path, needs } of PAGES) {
    test(`${path}: heading and content are in the raw HTML`, async ({ request }, testInfo) => {
      // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move: no browser is used, so the second project would repeat the same requests
      test.skip(testInfo.project.name !== "desktop", "raw HTML, no viewport: one project is enough");
      const res = await request.get(path);
      expect(res.status()).toBe(200);
      const html = await res.text();
      // Control: this is the app's document, not an error page or a redirect body.
      expect(html, "control: the site footer is in the HTML").toContain("data-site-footer");
      for (const needle of needs) expectVisible(html, needle, path);
    });
  }

  for (const live of LIVE) {
    test(`first row of ${live.feed}${live.path ? "" : ", its business"}: its page has a heading in the raw HTML`, async ({ request }, testInfo) => {
      // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move
      test.skip(testInfo.project.name !== "desktop", "raw HTML, no viewport: one project is enough");
      const feed = await readList(request, live.feed);
      expect(feed.ok(), `control: ${live.feed} must answer`).toBe(true);
      const body = await feed.json();
      // Businesses other specs create and delete mid-run are left out (MEH-3845).
      const rows = stableCatalog<{ id: string; producer_id?: string }>(Array.isArray(body) ? body : (body?.items ?? [])).filter(
        (r) => !live.feed.includes("group-buys") || Boolean(r.producer_id),
      );
      testInfo.annotations.push({ type: "rows", description: `${live.feed}: ${rows.length}` });
      // The PR run's seed puts a row in every one of these feeds, so an empty one
      // there is a fault in the feed and must not pass as a skip (MEH-4467). On
      // staging the demo event may have passed: that is said in the report.
      // eslint-disable-next-line playwright/no-skipped-test -- only on a backend this run did not seed (env); the count is in the report
      test.skip(!LOCAL_BACKEND && rows.length === 0, `no row in ${live.feed} on this backend`);
      expect(rows.length, `the seed has a row in ${live.feed}`).toBeGreaterThan(0);
      const path = live.path
        ? live.path(rows[0] as never)
        : await openGroupBuyProducerPath(request, rows[0].producer_id!);
      const res = await request.get(path);
      expect(res.status(), path).toBe(200);
      const html = await res.text();
      expect(html, "control: the site footer is in the HTML").toContain("data-site-footer");
      expectVisible(html, "<h1", path);
    });
  }
});
