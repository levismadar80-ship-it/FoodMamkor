import { test, expect } from "./_cloudinary-stub";
import { installLoadGuard, loadGuardFailures, apiErrorSource, CONSOLE_ALLOW, CLS_LIMIT, KNOWN_CLS, type LoadGuardState } from "./_load-guard";
import { resizeLoopLines } from "./_resize-loop";

/**
 * MEH-3809 self-test for the load guard (testing.md «A classifier ships a
 * self-test»). Every case runs the REAL guard (`_load-guard.ts`), on pages
 * served by page.route so the answer is known in advance, plus one case on the
 * real home page so the probe is shown alive against the app itself.
 *
 * The guard's own teardown is off in this file (`loadGuard: "off"`): these
 * pages misbehave on purpose. Each test installs the guard by hand and asserts
 * what it found.
 */
test.use({ loadGuard: "off" });

const SELFTEST = "/__load-guard-selftest";

function servePage(body: string) {
  return async ({ page }: { page: import("@playwright/test").Page }) => {
    await page.route(`**${SELFTEST}`, (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><html><body>${body}</body></html>` }),
    );
  };
}

const LATE_BLOCK = `
  <div id="content" style="height:2000px;background:#eee">content</div>
  <script>
    setTimeout(() => {
      const b = document.createElement("div");
      b.id = "late-banner";
      b.style.height = "400px";
      document.body.prepend(b);
    }, 1000);
  </script>`;

const STABLE = `<div id="content" style="height:2000px;background:#eee">content</div>`;

async function settle(page: import("@playwright/test").Page) {
  // Two animation frames after the late block's timer: the shift is reported.
  // A fixed wait on purpose: the page's own 1 s timer is the subject, and
  // "no shift happened" has nothing in the DOM to await.
  // eslint-disable-next-line playwright/no-wait-for-timeout -- the page's own 1 s timer is the subject (see above)
  await page.waitForTimeout(1500);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

test.describe("load guard self-test (MEH-3809)", () => {
  test("a block inserted 1 s after load fails the CLS check, naming the page", async ({ page, browserName }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the browser engine, which the product cannot move: layout-shift entries are Chromium-only
    test.skip(browserName !== "chromium", "layout-shift entries exist only in Chromium; the guard says so instead of reading 0");
    await servePage(LATE_BLOCK)({ page });
    const state = await installLoadGuard(page);
    await page.goto(SELFTEST);
    await settle(page);
    const failures = loadGuardFailures(state, { browserName, navigated: true });
    const cls = failures.filter((f) => f.startsWith("layout shift:"));
    expect(cls, failures.join("\n")).toHaveLength(1);
    expect(cls[0]).toContain(SELFTEST);
    expect(cls[0]).toContain(`> ${CLS_LIMIT}`);
    // MEH-3893: the moved element's old and new box, so a CI log alone tells
    // a block pushed down (y grows, h same) from an element that resized.
    expect(cls[0]).toMatch(/div#content \(y-?\d+ h\d+ w\d+ → y-?\d+ h\d+ w\d+\)/);
    expect(cls[0]).toMatch(/viewport \d+x\d+ scrollY \d+/);
  });

  test("the same page without the late block is clean", async ({ page, browserName }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the browser engine, which the product cannot move: layout-shift entries are Chromium-only
    test.skip(browserName !== "chromium", "layout-shift entries exist only in Chromium");
    await servePage(STABLE)({ page });
    const state = await installLoadGuard(page);
    await page.goto(SELFTEST);
    await settle(page);
    expect(state.ready.some((r) => r.supported), "observer never reported installed").toBe(true);
    expect(loadGuardFailures(state, { browserName, navigated: true })).toEqual([]);
  });

  test("an app console.error and a pageerror fail; the browser's network log does not", async ({ page, browserName }) => {
    await servePage(`
      <script>
        console.error("SENTINEL: a real application error");
        console.error("Failed to load resource: the server responded with a status of 404 ()");
        setTimeout(() => { throw new Error("SENTINEL uncaught"); }, 0);
      </script>${STABLE}`)({ page });
    const state = await installLoadGuard(page);
    await page.goto(SELFTEST);
    await settle(page);
    const failures = loadGuardFailures(state, { browserName, navigated: true });
    expect(failures.some((f) => f.includes("SENTINEL: a real application error")), failures.join("\n")).toBe(true);
    expect(failures.some((f) => f.startsWith("pageerror:") && f.includes("SENTINEL uncaught")), failures.join("\n")).toBe(true);
    expect(failures.some((f) => f.includes("Failed to load resource")), failures.join("\n")).toBe(false);
  });

  test("a hydration error fails even when an allowlist entry would match it", async ({ browserName }) => {
    const state = { errors: ["console.error: Uncaught Error: Minified React error #418; visit https://react.dev/errors/418"], shifts: [], ready: [] };
    const failures = loadGuardFailures(state, {
      browserName,
      navigated: false,
      allow: [{ pattern: /.*/, reason: "match-everything, for the test", card: "MEH-3809" }],
    });
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatch(/^hydration mismatch/);
  });

  test("CONSOLE_ALLOW does not swallow arbitrary text", () => {
    expect(CONSOLE_ALLOW.some((a) => a.pattern.test("SENTINEL: a real application error"))).toBe(false);
  });

  test("WebKit's cancelled-fetch pageerror is allowed on WebKit only, and only as a pageerror", () => {
    const cancelled = "pageerror: Fetch API cannot load https://localhost:3443/api/categories due to access control checks.";
    const state = (e: string) => ({ errors: [e], shifts: [], ready: [] });
    expect(loadGuardFailures(state(cancelled), { browserName: "webkit", navigated: false })).toEqual([]);
    expect(loadGuardFailures(state(cancelled), { browserName: "chromium", navigated: false })).toHaveLength(1);
    const asConsole = cancelled.replace(/^pageerror: /, "console.error: ");
    expect(loadGuardFailures(state(asConsole), { browserName: "webkit", navigated: false })).toHaveLength(1);
  });

  test("the Speed Insights refusal is allowed; another refused script is not", () => {
    const state = (e: string) => ({ errors: [e], shifts: [], ready: [] });
    const si =
      'console.error: Refused to execute https://localhost:3443/_vercel/speed-insights/script.js as script because "X-Content-Type-Options: nosniff" was given';
    expect(loadGuardFailures(state(si), { browserName: "webkit", navigated: false })).toEqual([]);
    const other = si.replace("/_vercel/speed-insights/script.js", "/_next/static/chunks/app.js");
    expect(loadGuardFailures(state(other), { browserName: "webkit", navigated: false })).toHaveLength(1);
    // Chromium's wording for the same refusal, read off the first Chromium run.
    const siChromium =
      "console.error: Refused to execute script from 'http://localhost:3000/_vercel/speed-insights/script.js' because its MIME type ('text/plain') is not executable, and strict MIME type checking is enabled.";
    expect(loadGuardFailures(state(siChromium), { browserName: "chromium", navigated: false })).toEqual([]);
    const otherChromium = siChromium.replace("/_vercel/speed-insights/script.js", "/_next/static/chunks/app.js");
    expect(loadGuardFailures(state(otherChromium), { browserName: "chromium", navigated: false })).toHaveLength(1);
  });

  // MEH-4821: the browser is made to print each message for real, so a line
  // whose wording the browser dropped fails here. The Google sign-in script's own
  // line and WebKit's cancelled fetch cannot be forced from here.
  test("CONSOLE_ALLOW still matches what this browser prints", async ({ page, browserName }) => {
    // Any localhost origin: the pages and the answers below are all served by the test.
    const origin = "http://localhost:3999";
    await page.route(`${origin}/`, (route) => route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><script src="/_vercel/speed-insights/script.js"></script><img src="/missing.png">
        <script>const x = new XMLHttpRequest(); x.open("GET", "https://accounts.google.com/gsi/style"); x.send();</script>`,
    }));
    await page.route(`${origin}/missing.png`, (route) => route.fulfill({ status: 404, body: "" }));
    await page.route(`${origin}/_vercel/**`, (route) => route.fulfill({
      status: 404, contentType: "text/plain", headers: { "X-Content-Type-Options": "nosniff" }, body: "Not Found",
    }));
    await page.route("https://accounts.google.com/gsi/style", (route) => route.fulfill({
      contentType: "text/css",
      // Named on purpose: with no such header Playwright adds one that allows the page.
      headers: { "Access-Control-Allow-Origin": "https://example.com" },
      body: "",
    }));
    const printed: string[] = [];
    page.on("console", (m) => { if (m.type() === "error") printed.push(m.text()); });
    await page.goto(`${origin}/`);
    // eslint-disable-next-line playwright/no-conditional-in-test -- only Chromium prints this line, and the product cannot change which browser runs
    const marks = ["Failed to load resource", "_vercel", ...(browserName === "chromium" ? ["Access to XMLHttpRequest"] : [])];
    await expect.poll(() => marks.filter((mark) => {
      const rows = CONSOLE_ALLOW.filter((a) => a.pattern.source.includes(mark));
      return rows.length === 0 || !rows.every((a) => printed.some((text) => a.pattern.test(text)));
    }), { message: "CONSOLE_ALLOW lines this browser no longer prints", timeout: 10_000 }).toEqual([]);
  });

  test("KNOWN_CLS: a listed page passes under its ceiling, fails above it; an unlisted page and errors still fail", () => {
    const shifted = (url: string, v: number, errors: string[] = []) => ({
      errors,
      shifts: [{ doc: 1, url, t: 500, v, src: "div#x" }],
      ready: [{ doc: 1, supported: true }],
    });
    const run = (s: ReturnType<typeof shifted>, cls?: boolean) =>
      loadGuardFailures(s, { browserName: "chromium", navigated: true, cls });
    // Anchored to a real row: the dashboard, at a value measured on PR #5280.
    expect(KNOWN_CLS.some((k) => k.card === "MEH-3817")).toBe(true);
    expect(run(shifted("/producer/dashboard/edit?group=products", 0.548))).toEqual([]);
    expect(run(shifted("/en/producer/dashboard/edit", 0.55))).toEqual([]);
    // A row removed when its fix merged: the dashboard home now fails at 0.1.
    expect(run(shifted("/producer/dashboard", 0.3))).toHaveLength(1);
    // Worse than the ceiling: still red, and says it got worse.
    const worse = run(shifted("/producer/dashboard/edit", 1.6));
    expect(worse).toHaveLength(1);
    expect(worse[0]).toContain("got worse");
    // A page that is not listed fails at the plain limit, a lookalike path too.
    expect(run(shifted("/producers", CLS_LIMIT + 0.05))).toHaveLength(1);
    expect(run(shifted("/producer/dashboard/editx", 0.3))).toHaveLength(1);
    // MEH-3878: /recommend passes under 0.62, fails above it; a lookalike fails.
    expect(run(shifted("/recommend", 0.41))).toEqual([]);
    expect(run(shifted("/recommend", 0.7))).toHaveLength(1);
    expect(run(shifted("/recommendx", 0.41))).toHaveLength(1);
    // A row removed when its fix merged: home with a city fails at 0.1 again (MEH-3887).
    expect(KNOWN_CLS.some((k) => k.card === "MEH-3887")).toBe(false);
    expect(run(shifted("/?city=haifa", 0.105))).toHaveLength(1);
    // A row with a query covers that state only. No live row uses `query` since
    // MEH-3887's was removed, so the matching is held with a row of its own.
    const withQuery = [{ path: /^\/$/, query: /[?&]city=/, ceiling: 0.16, reason: "self-test", card: "SELF-TEST" }];
    const runQ = (st: ReturnType<typeof shifted>) =>
      loadGuardFailures(st, { browserName: "chromium", navigated: true, known: withQuery });
    expect(runQ(shifted("/?city=haifa", 0.105))).toEqual([]);
    expect(runQ(shifted("/en?view=list&city=haifa", 0.105))).toEqual([]);
    expect(runQ(shifted("/", 0.105))).toHaveLength(1);
    expect(runQ(shifted("/?view=list", 0.105))).toHaveLength(1);
    // A listed page never hides an error.
    expect(run(shifted("/producer/dashboard/edit", 0.3, ["pageerror: boom"]))).toEqual(["pageerror: boom"]);
    // "errors" mode (cls: false) drops CLS only.
    expect(run(shifted("/producers", 0.9), false)).toEqual([]);
    expect(run(shifted("/producers", 0.9, ["console.error: boom"]), false)).toEqual(["console.error: boom"]);
  });

  test("Google sign-in noise from the localhost origin is allowed; our own CORS and other CSP refusals are not", () => {
    const state = (e: string) => ({ errors: [e], shifts: [], ready: [] });
    const fails = (e: string) => loadGuardFailures(state(e), { browserName: "chromium", navigated: false }).length;
    expect(fails("console.error: [GSI_LOGGER]: The given origin is not allowed for the given client ID.")).toBe(0);
    const gsiCors =
      "console.error: Access to XMLHttpRequest at 'https://accounts.google.com/gsi/style' from origin 'http://localhost:3000' has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present on the requested resource.";
    expect(fails(gsiCors)).toBe(0);
    expect(fails(gsiCors.replace("https://accounts.google.com/gsi/style", "https://staging.mehamakor.co.il/api/producers"))).toBe(1);
    expect(fails(gsiCors.replace("http://localhost:3000", "https://mehamakor.co.il"))).toBe(1);
    const bread =
      "console.error: Loading the image 'https://bread.jpg/' violates the following Content Security Policy directive: \"img-src 'self' https://res.cloudinary.com\".";
    expect(fails(bread)).toBe(0);
    expect(fails(bread.replace("https://bread.jpg/", "https://evil.example.com/x.png"))).toBe(1);
    // MEH-3909: WebKit's wording of the same refusal, real text from the nightly.
    const breadWebkit =
      "console.error: Refused to load https://bread.jpg/ because it does not appear in the img-src directive of the Content Security Policy.";
    const failsOn = (browserName: string, e: string) =>
      loadGuardFailures(state(e), { browserName, navigated: false }).length;
    expect(failsOn("webkit", breadWebkit)).toBe(0);
    expect(failsOn("chromium", breadWebkit)).toBe(1);
    expect(failsOn("webkit", breadWebkit.replace("https://bread.jpg/", "https://evil.example.com/x.png"))).toBe(1);
  });

  // MEH-3879: WebKit cancels the chunk scripts of a page a test leaves while it
  // is still loading, and the old page logs ChunkLoadError. Real cases: CI job
  // 140093540361 (05-map-navigation.spec.ts:169, `goto` right after an
  // assertion) and the nightly of MEH-3879 (35-archetype-channel-smoke).
  test("a ChunkLoadError is excused only for a chunk whose request was cancelled, not one that got a 404", () => {
    const chunk = "/_next/static/chunks/3q7c6_-lg_fwp.js";
    const err = `console.error: ChunkLoadError: Failed to load chunk ${chunk} from module 760753`;
    const fails = (failedRequests: { path: string; errorText: string; status: number | null }[]) =>
      loadGuardFailures({ errors: [err], shifts: [], ready: [], failedRequests }, { browserName: "webkit", navigated: true }).length;
    // Cancelled before any response, or mid-way through its 200 body: noise.
    expect(fails([{ path: chunk, errorText: "Load request cancelled", status: null }])).toBe(0);
    expect(fails([{ path: chunk, errorText: "cancelled", status: 200 }])).toBe(0);
    // Really missing: it got a 404 first (Chromium then also fires requestfailed).
    expect(fails([{ path: chunk, errorText: "net::ERR_ABORTED", status: 404 }])).toBe(1);
    // No failed request at all, or a different chunk cancelled: not excused.
    expect(fails([])).toBe(1);
    expect(fails([{ path: "/_next/static/chunks/other.js", errorText: "cancelled", status: null }])).toBe(1);
  });

  // 13/12 (PR 6450 run 49138360457, WebKit): a ChunkLoadError with no failed
  // request on record failed the guard and said nothing about its request.
  test("a ChunkLoadError that is not excused says what happened to its chunk's request", () => {
    const chunk = "/_next/static/chunks/3gcttu1y6z72_.js";
    const err = `pageerror: ChunkLoadError: Failed to load chunk ${chunk} from module 943331`;
    const say = (chunkRequests: { path: string; status: number | null }[], failedRequests: { path: string; errorText: string; status: number | null }[] = []) =>
      loadGuardFailures({ errors: [err], shifts: [], ready: [], failedRequests, chunkRequests }, { browserName: "webkit", navigated: true }).join("\n");
    expect(say([])).toContain("the page made no request for it that Playwright saw");
    expect(say([{ path: chunk, status: 502 }])).toContain("requested 1×, answered 502");
    expect(say([{ path: chunk, status: null }])).toContain("answered no response recorded");
    expect(say([{ path: chunk, status: 404 }], [{ path: chunk, errorText: "net::ERR_ABORTED", status: 404 }])).toContain("failed: net::ERR_ABORTED, status 404");
  });

  // 14/12 (CI runs 49203219464, 49203227333, WebKit, producer-detail.spec.ts:471):
  // the old page's ChunkLoadError for a chunk WebKit cancelled before its
  // request was ever reported, raised while the test's `goto` was under way.
  test("a ChunkLoadError no request shows missing is excused only when the old page raised it on its way out", () => {
    const chunk = "/_next/static/chunks/3gcttu1y6z72_.js";
    const err = `pageerror: ChunkLoadError: Failed to load chunk ${chunk} from module 943331`;
    const fails = (errors: string[], leavingErrors: number[], chunkRequests: { path: string; status: number | null }[] = []) =>
      loadGuardFailures({ errors, shifts: [], ready: [], failedRequests: [], chunkRequests, leavingErrors }, { browserName: "webkit", navigated: true }).length;
    expect(fails([err], [0])).toBe(0);
    // Raised while the page was staying: a real failure.
    expect(fails([err], [])).toBe(1);
    // The same text once while the page stayed, once on the way out: only the second is excused.
    expect(fails([err, err], [1])).toBe(1);
    // A request answered 404 (a missing file) or 502 (a broken server): not excused.
    expect(fails([err], [0], [{ path: chunk, status: 404 }])).toBe(1);
    expect(fails([err], [0], [{ path: chunk, status: 502 }])).toBe(1);
    expect(fails([err], [0], [{ path: chunk, status: 200 }, { path: chunk, status: 404 }])).toBe(1);
    // CI run 49240323461 (:557): the next page asked for the same chunk and got
    // a 200, on the same tab's record. Nothing shows the chunk missing: excused.
    expect(fails([err], [0], [{ path: chunk, status: 200 }])).toBe(0);
    expect(fails([err], [0], [{ path: chunk, status: null }])).toBe(0);
    // Chromium can record the next page's request for the chunk as a 304 (served
    // from the revalidated cache): the file is there, so it is excused like a 200...
    expect(fails([err], [0], [{ path: chunk, status: 304 }])).toBe(0);
    // ...while a 404 next to it still fails.
    expect(fails([err], [0], [{ path: chunk, status: 304 }, { path: chunk, status: 404 }])).toBe(1);
    // ...but only on the way out.
    expect(fails([err], [], [{ path: chunk, status: 200 }])).toBe(1);
    // Another error raised on the way out is not excused by this rule.
    expect(fails(["pageerror: TypeError: x is undefined"], [0])).toBe(1);
  });

  test("the recorder marks the errors the old page raises while the next page is on its way, and only those", async ({ page }) => {
    // The old page throws every 20 ms. The next page's request is held 400 ms,
    // so some throws land before the goto and some while it is under way.
    await servePage(`<script>let n = 0; setInterval(() => { n += 1; setTimeout(() => { throw new Error("tick " + n); }); }, 20);</script>`)({ page });
    let held = false;
    await page.route("**/__load-guard-selftest-next", async (route) => {
      held = true;
      await new Promise((r) => setTimeout(r, 400));
      await route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><html><body>next</body></html>" });
    });
    const state = await installLoadGuard(page);
    await page.goto(SELFTEST);
    await expect.poll(() => state.errors.length).toBeGreaterThan(2);
    const before = state.errors.length;
    expect(state.leavingErrors ?? []).toEqual([]);
    await page.goto("/__load-guard-selftest-next");
    expect(held).toBe(true);
    const leaving = state.leavingErrors ?? [];
    expect(leaving.length, "errors raised while the held navigation was under way").toBeGreaterThan(0);
    expect(leaving.every((i) => i >= before), "an error raised before the goto counts as leaving").toBe(true);
    const after = state.errors.length;
    await page.evaluate(() => setTimeout(() => { throw new Error("on the new page"); }));
    await expect.poll(() => state.errors.length).toBeGreaterThan(after);
    expect(leaving).not.toContain(state.errors.indexOf("pageerror: on the new page"));
  });

  test("a navigation answered 204 leaves the old page in place, and its later errors are not marked as leaving", async ({ page }) => {
    await servePage("<p>stays</p>")({ page });
    await page.route("**/__load-guard-selftest-204", (route) => route.fulfill({ status: 204, body: "" }));
    const state = await installLoadGuard(page);
    await page.goto(SELFTEST);
    await page.goto("/__load-guard-selftest-204").catch(() => null); // engines differ: some reject a 204 navigation
    await expect(page.getByText("stays")).toBeVisible();
    await page.evaluate(() => setTimeout(() => { throw new Error("after the 204"); }));
    await expect.poll(() => state.errors.indexOf("pageerror: after the 204")).toBeGreaterThanOrEqual(0);
    expect(state.leavingErrors ?? []).not.toContain(state.errors.indexOf("pageerror: after the 204"));
  });

  const ABORTED_CHUNK = "/_next/static/chunks/__selftest-aborted.js";
  const MISSING_CHUNK = "/_next/static/chunks/__selftest-missing.js";
  async function loadChunks(page: import("@playwright/test").Page) {
    await page.route(`**${ABORTED_CHUNK}`, (r) => r.abort("aborted"));
    await page.route(`**${MISSING_CHUNK}`, (r) => r.fulfill({ status: 404, contentType: "text/plain", body: "nope" }));
    await servePage(`<script src="${ABORTED_CHUNK}"></script><script src="${MISSING_CHUNK}"></script>`)({ page });
    const state = await installLoadGuard(page);
    await page.goto(SELFTEST);
    return state;
  }
  const failed = (state: LoadGuardState, path: string) =>
    (state.failedRequests ?? []).filter((f) => f.path === path);

  test("the recorder marks a cancelled chunk request as having no response", async ({ page }) => {
    const state = await loadChunks(page);
    await expect.poll(() => failed(state, ABORTED_CHUNK).length).toBeGreaterThan(0);
    expect(failed(state, ABORTED_CHUNK).every((f) => f.status === null)).toBe(true);
  });

  test("the recorder lists every chunk request with the status it got", async ({ page }) => {
    const state = await loadChunks(page);
    const asked = (path: string) => (state.chunkRequests ?? []).filter((c) => c.path === path);
    await expect.poll(() => asked(MISSING_CHUNK).map((c) => c.status)).toContain(404);
    await expect.poll(() => asked(ABORTED_CHUNK).length).toBeGreaterThan(0);
    expect(asked(ABORTED_CHUNK).every((c) => c.status === null)).toBe(true);
  });

  test("the recorder keeps the 404 of a missing chunk that Chromium also reports as failed", async ({ page, browserName }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the browser engine, which the product cannot move: only Chromium fires requestfailed for a script that got a 404
    test.skip(browserName !== "chromium", "only Chromium reports a 404 script as requestfailed");
    const state = await loadChunks(page);
    await expect.poll(() => failed(state, MISSING_CHUNK).map((f) => f.status)).toContain(404);
    expect(failed(state, MISSING_CHUNK).every((f) => f.status === 404)).toBe(true);
  });

  // MEH-4502: an /api 5xx is printed with who made it. Two answers fulfilled
  // with known headers: the local Next proxy's bare 500 and a backend 500.
  // Real GET routes (testing.md: the contract audit scans e2e too); page.route answers both.
  test("an /api 500 is recorded with who made it: the Next proxy (no header) or the backend (X-Request-ID)", async ({ page }) => {
    await page.route("**/api/cities", (route) =>
      route.fulfill({ status: 500, contentType: "text/plain", body: "Internal Server Error" }),
    );
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({ status: 500, headers: { "x-request-id": "abc123" }, contentType: "application/json", body: "{}" }),
    );
    await servePage(`<script>fetch("/api/cities");fetch("/api/auth/me");</script>`)({ page });
    const state = await installLoadGuard(page);
    await page.goto(SELFTEST);
    await expect.poll(() => (state.apiErrors ?? []).length).toBe(2);
    const by = (p: string) => state.apiErrors?.find((a) => a.path === p)?.madeBy ?? "";
    expect(by("/api/cities")).toContain("no backend header came back");
    expect(by("/api/auth/me")).toBe("the backend (x-request-id abc123)");
    expect(apiErrorSource({ "x-railway-request-id": "r1" })).toBe("the backend (x-railway-request-id r1)");
  });

  test("a ResizeObserver loop names the element that was left out, and observers still get their sizes", async ({ page }) => {
    // The inner box is told its size, and its answer resizes the outer one, which the browser cannot report in the same frame.
    await servePage(`<div id="outer" style="width:200px"><div id="inner" style="height:20px"></div></div>
      <script>
        window.told = [];
        new ResizeObserver((e) => window.told.push(Math.round(e[0].contentRect.width))).observe(document.getElementById("outer"));
        const inner = new ResizeObserver(() => { document.getElementById("outer").style.width = "300px"; });
        setTimeout(() => inner.observe(document.getElementById("inner")), 100);
      </script>`)({ page });
    const state = await installLoadGuard(page);
    await page.goto(SELFTEST);
    await expect.poll(() => (state.resizeLoops ?? []).length).toBeGreaterThan(0);
    expect(resizeLoopLines(state.resizeLoops)).toContain("not delivered div#outer 200x20 → 300x20");
    expect(resizeLoopLines(state.resizeLoops)).toContain("div#inner 200x20");
    await expect.poll(() => page.evaluate(() => (window as unknown as { told: number[] }).told), { message: "control: the page's own observer was called as usual" }).toEqual([200, 300]);
  });

  test("on Chromium, a probe that never reported fails instead of reading green", () => {
    const failures = loadGuardFailures({ errors: [], shifts: [], ready: [] }, { browserName: "chromium", navigated: true });
    expect(failures.some((f) => f.includes("observer never reported"))).toBe(true);
  });

  test("on the real home page the probe is alive", async ({ page, browserName }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the browser engine, which the product cannot move: layout-shift entries are Chromium-only
    test.skip(browserName !== "chromium", "layout-shift entries exist only in Chromium");
    const state = await installLoadGuard(page);
    await page.goto("/");
    // The hero renders on both widths (the location control is phone-hidden since 15/12).
    await expect(page.getByTestId("home-hero")).toBeVisible({ timeout: 15_000 });
    expect(state.ready.some((r) => r.supported), "observer never reported installed on /").toBe(true);
  });
});
