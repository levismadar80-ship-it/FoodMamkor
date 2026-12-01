import { test, expect } from "@playwright/test";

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
 */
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
      for (const needle of needs) {
        expect(html.includes(needle), `${needle} in the server HTML of ${path}`).toBe(true);
      }
    });
  }
});
