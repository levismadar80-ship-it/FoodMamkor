/**
 * Self-test for _main-thread-probe.ts (MEH-4854): each way a page can fail to
 * answer gets its own verdict, and a passing test gets none. The pages are made
 * here and never reach the site. A second context is used, so the fixture's own
 * probe is not on the page under test. The last test holds the wiring in
 * _cloudinary-stub.ts: a passing test may end while a page load is waiting.
 */
import type { Page } from "@playwright/test";
import { test, expect, freshContext } from "./_cloudinary-stub";
import { explainFailure, installMainThreadProbe } from "./_main-thread-probe";

const AT = "http://main-thread.test/";
const PAGE = `<!doctype html><title>t</title><script>
function spinForever() { for (;;) {} }
function spinFor(ms) { const end = performance.now() + ms; while (performance.now() < end) {} }
</script>`;

type Status = "failed" | "passed";
const report = (status: Status) => ({ status, expectedStatus: "passed" as const, annotations: [] as { type: string; description?: string }[], attach: async () => {} });

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const WAYS: { name: string; status: Status; make: (page: Page) => Promise<unknown>; verdict: string }[] = [
  { name: "an endless loop is busy, and names the function", status: "failed", verdict: "busy: spinForever", make: (page) => page.evaluate("setTimeout(spinForever, 0)") },
  { name: "a long task that ends is slow, not busy", status: "failed", verdict: "slow:", make: (page) => page.evaluate("setTimeout(() => spinFor(1600), 0)") },
  { name: "a page that answers is idle", status: "failed", verdict: "idle", make: async () => {} },
  { name: "a page load that waits for its server is loading", status: "failed", verdict: `loading: ${AT}slow`, make: (page) => page.evaluate("location.href = '/slow'") },
  { name: "a passing test gets no verdict", status: "passed", verdict: "none", make: async () => {} },
];

for (const { name, status, make, verdict } of WAYS) {
  test(name, async ({ browser, browserName }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the browser, which the product cannot move: the probe speaks Chromium's protocol only
    test.skip(browserName !== "chromium", "the probe is Chromium only");
    const context = await freshContext(browser);
    const page = await context.newPage();
    await page.route(`${AT}**`, (route) => (route.request().url().endsWith("/slow") ? undefined : route.fulfill({ contentType: "text/html", body: PAGE })));
    const probe = await installMainThreadProbe(page, browserName);
    expect(probe).not.toBeNull();
    await page.goto(AT);
    await make(page);
    await wait(100); // the timer above starts after its evaluate returned
    const info = report(status);
    const said = await explainFailure(page, probe, info);
    // The first words only: what follows is the frame's file and line.
    expect((said ?? "none").slice(0, verdict.length)).toBe(verdict);
    expect(info.annotations.map((a) => a.description)).toEqual([said].filter(Boolean));
    await context.close();
  });
}

test("a test that ends while a page load waits 7 s still passes", async ({ page }) => {
  await page.route(`${AT}**`, async (route) => {
    if (route.request().url().endsWith("/slow")) await wait(7000);
    await route.fulfill({ contentType: "text/html", body: PAGE });
  });
  await page.goto(AT);
  await page.evaluate("location.href = '/slow'");
  await expect.poll(() => page.url()).toBe(AT);
});
