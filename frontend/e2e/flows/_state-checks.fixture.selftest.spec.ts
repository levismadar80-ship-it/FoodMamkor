/**
 * Self-test for the `stateChecks` fixture in _cloudinary-stub.ts, in `fail`
 * mode: a page that ENDS with two overlapping pinned bars must fail the test.
 * It proves the whole wiring (context binding, init script, teardown run, the
 * throw), which the page-level self-test cannot. Sapir 15/12, MEH-3080.
 */
import { test, expect } from "./_cloudinary-stub";

test.use({ stateChecksMode: "fail" });

const BODY =
  `<div style="position:fixed;top:0;left:0;right:0;height:60px;background:#ccc">header</div>` +
  `<div id="rail" style="position:fixed;top:61px;left:0;right:0;height:60px;background:#eee">rail</div>`;

async function load(page: import("@playwright/test").Page): Promise<void> {
  await page.route("http://state-checks.test/", (r) =>
    r.fulfill({ contentType: "text/html; charset=utf-8", body: BODY }),
  );
  await page.goto("http://state-checks.test/");
}

test("a clean end state passes in fail mode", async ({ page }) => {
  await load(page);
  await expect(page.locator("#rail")).toBeVisible();
});

// eslint-disable-next-line playwright/expect-expect -- the assertion is the fixture's teardown, and test.fail() expects it to fail; an expect here would test something else.
test("an overlap the test ends in fails the test at teardown", async ({ page }) => {
  // The failure is thrown by the fixture's teardown, after this body ends.
  test.fail();
  await load(page);
  // Moved under the header with no scroll and no dialog: only the teardown run can see it.
  await page.evaluate(() => ((document.getElementById("rail") as HTMLElement).style.top = "36px"));
});
