/**
 * Self-test for _main-thread-probe.ts (MEH-4854): each way a page can fail to
 * answer gets its own verdict, and a passing test gets none. The pages are made
 * here and never reach the site. A second context is used, so the fixture's own
 * probe is not on the page under test. The last test holds the wiring in
 * _cloudinary-stub.ts: a passing test may end while a page load is waiting.
 * No busy page here runs on a clock: a 1.6 s task was over before a slow CI
 * runner asked, and the verdict was «idle» (28/12/2026).
 */
import type { Page } from "@playwright/test";
import { test, expect, freshContext } from "./_cloudinary-stub";
import { explainFailure, installMainThreadProbe, type MainThreadProbe } from "./_main-thread-probe";

const AT = "http://main-thread.test/";
const PAGE = `<!doctype html><title>t</title><script>
function spinForever() { for (;;) {} }
let seen = false;
function spinUntilSeen() { while (!seen) {} }
</script>`;

type Status = "failed" | "passed";
const report = (status: Status) => ({ status, expectedStatus: "passed" as const, annotations: [] as { type: string; description?: string }[], attach: async () => {} });

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Starts JavaScript that does not return. It goes through the probe's own
 * session, which keeps its commands in order: the probe's question always
 * arrives after the loop began, however slow the machine is.
 */
const run = ({ cdp }: MainThreadProbe, expression: string) => void cdp.send("Runtime.evaluate", { expression }).catch(() => {});

/** Ends the loop once the probe has stopped it to read its stack, so it is always seen running and always finishes. */
const spinUntilSeen = (probe: MainThreadProbe) => {
  probe.cdp.on("Debugger.paused", () => run(probe, "seen = true"));
  run(probe, "spinUntilSeen()");
};

const WAYS: { name: string; status: Status; make: (page: Page, probe: MainThreadProbe) => unknown; verdict: string }[] = [
  { name: "an endless loop is busy, and names the function", status: "failed", verdict: "busy: spinForever", make: (_page, probe) => run(probe, "spinForever()") },
  { name: "a long task that ends is slow, not busy", status: "failed", verdict: "slow: spinUntilSeen", make: (_page, probe) => spinUntilSeen(probe) },
  { name: "a page that answers is idle", status: "failed", verdict: "idle", make: async () => {} },
  { name: "a page load that waits for its server is loading", status: "failed", verdict: `loading: ${AT}slow`, make: (page) => Promise.all([page.waitForRequest(`${AT}slow`), page.evaluate("location.href = '/slow'")]) },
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
    if (!probe) throw new Error("the probe did not attach");
    await page.goto(AT);
    await make(page, probe);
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
