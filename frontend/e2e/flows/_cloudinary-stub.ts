/**
 * Module:   _cloudinary-stub
 * Purpose:  Stub Cloudinary image delivery for every e2e/flows/** spec, so the
 *           suite stops billing real Cloudinary bandwidth on every CI run.
 * Touches:  page.route() on the Playwright `page` fixture — no DOM, no app code.
 * Does NOT: touch e2e/visual/** (VRT needs real image bytes to compare pixels)
 *           and does NOT assert anything — specs keep their own assertions.
 * Related:  frontend/playwright.config.ts:35 (testMatch — the flows-vs-visual
 *           seam this file is scoped to by import, not by config) ·
 *           frontend/next.config.js (images.remotePatterns: res.cloudinary.com) ·
 *           frontend/lib/cloudinary.js (optimizeCloudinary — every Cloudinary
 *           URL in the app is built here) · frontend/components/ImageWithFallback.jsx
 *           (the shared next/image wrapper most producer/product imagery goes
 *           through) · frontend/e2e/CLAUDE.md (MEH-1968 stub-vs-mock taxonomy)
 * History:  MEH-4190 (also stubs img.mehamakor.co.il, the R2 copies);
 *           MEH-1925 (creation, bandwidth-cut chunk); MEH-2957 (also installs
 *           _unstubbed-me-guard — an unstubbed /producers/me call from a
 *           fake-token spec now fails the test with its URL); MEH-3809 (also
 *           installs _load-guard — page errors, hydration, CLS > 0.1).
 *
 * ── WHY TWO INTERCEPTION TARGETS, NOT ONE ───────────────────────────────────
 * A naive `page.route("**\/res.cloudinary.com/**", ...)` only catches requests
 * the BROWSER issues directly to Cloudinary — a CSS `background-image` (e.g.
 * HomeHero.jsx) or a plain `<img src="https://res.cloudinary.com/...">`.
 *
 * Most producer/product imagery goes through `next/image` (ImageWithFallback.jsx
 * wraps it, used by 12 files). `next.config.js` lists `res.cloudinary.com` under
 * `images.remotePatterns`, so `next/image` does NOT let the browser fetch
 * Cloudinary directly — the browser requests `/_next/image?url=<encoded>&w=..&q=..`
 * from the NEXT.JS SERVER, and the server fetches the real image from Cloudinary.
 * That server-side fetch is invisible to `page.route()`, which only sees
 * browser-issued requests. Stubbing only `res.cloudinary.com` therefore misses
 * the majority of the bandwidth this ticket exists to cut.
 *
 * The second route intercepts `/_next/image` itself, parses its own `url` query
 * param, and only stubs when THAT param points at `res.cloudinary.com` —
 * `images.unsplash.com` requests (also proxied through `/_next/image`) fall
 * through untouched via `route.continue()`, so unrelated imagery still renders
 * for real and unrelated network behaviour is not touched.
 *
 * ── WHY THIS IS A STUB, NOT A MOCK (MEH-1968) ───────────────────────────────
 * Per the taxonomy ratified in `e2e/CLAUDE.md`: a MOCK hides a network call the
 * spec's subject depends on; a STUB removes an incidental, unrelated one. Zero
 * flow specs assert on image bytes, `naturalWidth`/`naturalHeight`,
 * `toHaveScreenshot`, or a rendered `src` attribute (grepped across all 36
 * specs before writing this file) — image delivery is orthogonal to what these
 * specs check. That means this needs no justification against the three-
 * condition mock exception; it doesn't reach that clause at all.
 *
 * ── THE TWO MEASUREMENT KNOBS, AND WHY THEY ARE COMMITTED ───────────────────
 * The headline claim of this change is a request-count delta. A claim nobody
 * can re-derive is not evidence, so the instrument that produced it ships with
 * the fix rather than being a throwaway local edit:
 *
 *   E2E_CLOUDINARY_STUB=0   count but DON'T stub — `route.continue()` on every
 *                           match, which is behaviourally the pre-change suite.
 *                           This is the BASELINE arm.
 *   E2E_CLOUDINARY_COUNT=<path>  append `kind<TAB>disposition<TAB>url` per
 *                           matched request. `disposition=pass` means it
 *                           reached Cloudinary; `stub` means it did not.
 *
 * Neither is set in CI, so the committed default is "stub, don't count".
 *
 * The baseline arm doubles as this probe's CONTROL, which matters because a
 * counter that reports `0` after the fix is reporting exactly the reassuring
 * answer a completely dead counter would report (`.claude/rules/testing.md` —
 * "a probe whose null output is also its reassuring output is not evidence").
 * Run the baseline arm FIRST: if it does not produce a large non-zero count,
 * the counter is not wired and the post-fix `0` is worth nothing.
 */
import { appendFileSync } from "node:fs";
import {
  test as base,
  expect,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
  type Locator,
  type Route,
} from "@playwright/test";
import {
  guardFakeToken401,
  guardUnstubbedMe,
  stubCatalogConnectionsForFakeToken,
  stubEmailStatusForFakeToken,
  stubHolidayHoursForFakeToken,
} from "./_unstubbed-me-guard";
import { startWithListBudget } from "./_list-budget";
import { waitOutRefusals } from "./_list-read";
import { installLoadGuard, enforceLoadGuard, type LoadGuardMode } from "./_load-guard";
import { installMainThreadProbe, explainFailure } from "./_main-thread-probe";
// MEH-4467: records the pages each spec opens (only when E2E_ROUTE_MAP is set).
import { attachRouteRecorder } from "./_route-map";
import { stateChecksInitScript } from "./_state-checks";
// REUSES: lib/cloudinary.js — host match, not substring (CodeQL alert #32).
import { isCloudinaryUrl, R2_IMAGE_HOST } from "../../lib/cloudinary";

const STUB_ENABLED = process.env.E2E_CLOUDINARY_STUB !== "0";
const COUNT_FILE = process.env.E2E_CLOUDINARY_COUNT || "";

// `disposition` is the load-bearing column: `pass` means the request was let
// through and DID reach Cloudinary; `stub` means it was fulfilled locally and
// did not. Counting matches alone would report nearly the same total in both
// arms — the fixture sees the same requests either way — and would read as "the
// fix did nothing." What changes is where they terminate, so that is what the
// instrument records.
function record(kind: "direct" | "next-image", disposition: "pass" | "stub", url: string): void {
  if (!COUNT_FILE) return;
  appendFileSync(COUNT_FILE, `${kind}\t${disposition}\t${url}\n`);
}

// 1x1 transparent PNG, inlined so this file has zero disk I/O and no extra
// fixture asset to keep in sync.
const PLACEHOLDER_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

async function fulfillPlaceholder(route: Route): Promise<void> {
  await route.fulfill({
    status: 200,
    contentType: "image/png",
    body: PLACEHOLDER_PNG,
  });
}

/**
 * The three image routes, on a page or on a whole context. A spec that opens
 * its own context (browser.newContext) does not get the `page` fixture, so it
 * gets no stub unless it calls this, or opens the context with freshContext.
 * Without it, every image on the page comes from the real hosts, and
 * page.goto waits for them: the home page preloads its hero photo from
 * img.mehamakor.co.il, and a stalled answer held the `load` event past the
 * 30 s navigation timeout (69-viewport-parity, staging run 49671511906).
 */
async function stubImageHosts(on: Page | BrowserContext): Promise<void> {
  await on.route("**/res.cloudinary.com/**", async (route) => {
    record("direct", STUB_ENABLED ? "stub" : "pass", route.request().url());
    if (STUB_ENABLED) await fulfillPlaceholder(route);
    else await route.continue();
  });
  // MEH-4190: our R2 copies are the same images on another host.
  await on.route("**/img.mehamakor.co.il/**", async (route) => {
    record("direct", STUB_ENABLED ? "stub" : "pass", route.request().url());
    if (STUB_ENABLED) await fulfillPlaceholder(route);
    else await route.continue();
  });
  await on.route("**/_next/image**", async (route) => {
    const target = new URL(route.request().url()).searchParams.get("url") || "";
    if (!isCloudinaryUrl(target) && !target.startsWith(`${R2_IMAGE_HOST}/`)) {
      // Unsplash and any other remotePattern host — untouched, always real.
      await route.continue();
      return;
    }
    record("next-image", STUB_ENABLED ? "stub" : "pass", target);
    if (STUB_ENABLED) await fulfillPlaceholder(route);
    else await route.continue();
  });
}

/** browser.newContext with the image stub already on it. */
export async function freshContext(browser: Browser, options?: BrowserContextOptions): Promise<BrowserContext> {
  const ctx = await browser.newContext(options);
  await stubImageHosts(ctx);
  return ctx;
}

/** A window that does not fit at 200% text fails the test from this day on (MEH-4467). */
const WINDOW_BIG_TEXT_FAILS_FROM = "2026-12-31";
/** How long the end-of-test check waits for the page of a test that already failed (MEH-4854). */
const STATE_CHECK_ANSWER_MS = 5000;
/** The size is held from 375px up, as on the pages (spec 94); a narrower screen only warns. */
const windowDoesNotFit = (problem: string) => Number(/^window-big-text (\d+)px/.exec(problem)?.[1] ?? 0) >= 375;

// `page` is deliberately NOT declared in the extend generic: an empty generic is
// how Playwright is told this OVERRIDES the built-in fixture rather than
// declaring a new one that shadows it.
// MEH-3809: `loadGuard` is a new option fixture; `page` is still not declared
// in the generic, so it still overrides the built-in one.
export const test = base.extend<{
  loadGuard: LoadGuardMode;
  refusedReads: "wait" | "raw";
  stateChecksMode: "off" | "warn" | "fail";
  stateChecks: void;
}>({
  loadGuard: ["on", { option: true }],
  // A test about the refusal itself says `test.use({ refusedReads: "raw" })`:
  // its `get` then returns the first 429 or 503 as it is (_list-read.ts).
  refusedReads: ["wait", { option: true }],
  // Default from STATE_CHECKS; an option so the self-test can run the fixture in `fail` mode.
  stateChecksMode: [((process.env.STATE_CHECKS as "off" | "warn" | "fail") || "warn"), { option: true }],
  // Sapir 15/12 (MEH-3080): layout checks in the states a test reaches (a dialog
  // just opened, a scroll at rest). See _state-checks.ts. WARN only by default,
  // but for a window that does not fit at 200% text (see the date above);
  // STATE_CHECKS=fail fails the test, STATE_CHECKS=off disables it. Problems come
  // through a context binding, so a navigation or a closed page loses none.
  stateChecks: [
    async ({ context, stateChecksMode }, use, testInfo) => {
      const mode = stateChecksMode;
      if (mode === "off") {
        await use();
        return;
      }
      const found = new Set<string>();
      await context.exposeBinding("__stateReport", (_src, problem: string) => {
        found.add(String(problem));
      });
      await context.exposeBinding("__stateDetail", (_src, sizes: string) => console.log(`state-check sizes ${sizes}`));
      await context.addInitScript({ content: stateChecksInitScript() });
      await use();
      // Check the state the test ended in; timers still pending are cancelled.
      // MEH-4854: a frozen page never answers this evaluate; it waited 40 s on
      // three editor tests and put a teardown timeout over their real error. So
      // a test that already failed waits 5 s and moves on. A passing test waits
      // as before: a slow page load also gives no answer, and is no fault.
      const failed = testInfo.status !== testInfo.expectedStatus;
      for (const p of context.pages()) {
        if (p.isClosed()) continue;
        const ran = p
          .evaluate(() => (window as { __stateChecksRunNow?: () => Promise<unknown> }).__stateChecksRunNow?.())
          .catch(() => {});
        await (failed ? Promise.race([ran, new Promise((r) => setTimeout(r, STATE_CHECK_ANSWER_MS))]) : ran);
      }
      if (!found.size) return;
      const spec = testInfo.file.replace(/^.*\/e2e\//, "e2e/");
      const list = [...found];
      await testInfo.attach("state-checks", { body: list.join("\n"), contentType: "text/plain" });
      for (const p of list) console.log(`::warning::state-check ${spec} ${p}`);
      const failing = mode === "fail" ? list : new Date().toISOString() >= WINDOW_BIG_TEXT_FAILS_FROM ? list.filter(windowDoesNotFit) : [];
      if (failing.length) throw new Error(`state-checks found ${failing.length} problem(s):\n${failing.join("\n")}`);
    },
    { auto: true },
  ],
  request: async ({ request, refusedReads }, use) => {
    if (refusedReads === "wait") waitOutRefusals(request);
    await use(request);
  },
  page: async ({ page, baseURL, loadGuard, refusedReads, browserName }, use, testInfo) => {
    if (refusedReads === "wait") waitOutRefusals(page.request);
    attachRouteRecorder(page.context(), testInfo.file, testInfo.project.use.baseURL);
    await startWithListBudget(page.context(), testInfo);
    // MEH-3809: installed before any navigation, so the first document's
    // layout shifts and errors are seen. See _load-guard.ts.
    const loadState = loadGuard === "off" ? null : await installLoadGuard(page);
    // MEH-4854: on a failure, whether the page's own JavaScript was stuck, and where.
    const mainThread = await installMainThreadProbe(page, browserName);
    // Keep this last-resort fake-token guard on the fixture's context so its tabs share it.
    const specFile = testInfo.file.replace(/^.*\/e2e\//, "e2e/");
    if (!baseURL) throw new Error("The fake-token guard requires a configured Playwright baseURL");
    await guardFakeToken401(page.context(), baseURL, specFile);

    // MEH-2957: registered first, so every page.route a spec adds wins over it —
    // it only sees a /producers/me call nobody stubbed. See _unstubbed-me-guard.ts.
    await guardUnstubbedMe(page, specFile);
    // The dashboard's email-status hint, answered for a fake token only.
    await stubEmailStatusForFakeToken(page);
    // The dashboard's pre-holiday row (MEH-4568), «nothing to ask» for a fake token.
    await stubHolidayHoursForFakeToken(page);
    // The products card's catalog-sync block (MEH-4425), «none connected» for a fake token.
    await stubCatalogConnectionsForFakeToken(page);
    await stubImageHosts(page);
    await use(page);
    await explainFailure(page, mainThread, testInfo);
    if (loadState) await enforceLoadGuard(page, loadState, testInfo, { browserName, mode: loadGuard });
  },
});

export { expect };
export type { Page, Locator, Route, BrowserContext };
