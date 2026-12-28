import { test, expect, type Page } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";

/**
 * MEH-4698 — the quantity price outside the group-buy page, in a real browser.
 *
 * The positive case (a business with an open group buy that has a quantity
 * price) exists on no seeded backend, so this spec freezes it and captures
 * the group-buy row on the business page whole. (The line left the search card on
 * 26/12/2026.) Each project (desktop 1440, mobile) attaches its
 * full-page shots to the report, which is the PR's browser evidence.
 *
 * ── Placement + MEH-417 no-mocks EXCEPTION ────────────────────────────────
 * Same carve-out as delivery-cities-wrap.spec.ts (business page): the subject is what renders,
 * the data is noise. DO NOT copy into e2e/flows/.
 */

const FIXTURE = JSON.parse(
  fs.readFileSync(path.join(__dirname, "fixtures", "producer-detail-minimal.json"), "utf8"),
);

const GB_ID = "8f0d4a52-3c1e-4b7a-9d2f-6a1e5c3b7d90";

const GROUP_BUY = {
  id: GB_ID,
  producer_id: FIXTURE.id,
  title: "מארז דבש לחגים",
  product_name: "דבש פרחי בר",
  unit: "צנצנת",
  status: "open",
  commits_count: 4,
  min_participants: 10,
  deadline: "2099-01-01T00:00:00Z",
  price_per_unit_regular: "50.00",
  price_per_unit_group: "40.00",
  current_unit_price: "40.00",
  bulk_min_units: 6,
  bulk_price_per_unit: "32.00",
  joins_closed: false,
};

const PRODUCER_DETAIL_RE = /\/api\/producers\/[0-9a-f-]{36}(?:\?|$)/;

async function shot(page: Page, name: string) {
  await test.info().attach(name, {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });
}

// A valid long unbroken product name (200) and unit (50) must wrap, not clip.
const LONG_NAME = "דבש".repeat(66) + "ש";
const LONG_UNIT = "צנצנת".repeat(10);

async function noInnerOverflow(page: Page, testId: string) {
  const over = await page.getByTestId(testId).evaluateAll((els) =>
    els.flatMap((el) => [el, ...el.querySelectorAll("*")].map((n) => n.scrollWidth - n.clientWidth)),
  );
  expect(over.length, `${testId} must render`).toBeGreaterThan(0);
  expect(Math.max(...over), `no ${testId} may clip its text`).toBeLessThanOrEqual(1);
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(over, "the page must not scroll sideways").toBeLessThanOrEqual(1);
}

async function openBusinessPage(page: Page, groupBuys: unknown[]) {
  await page.route("**/api/group-buys*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(groupBuys) }),
  );
  await page.route(PRODUCER_DETAIL_RE, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(FIXTURE) }),
  );
  const listRes = await page.request.get("/api/producers", { params: { limit: 1 } });
  const list = listRes.ok() ? await listRes.json().catch(() => []) : [];
  // Any live business id clears the middleware's existence check; the page
  // itself renders the fixture.
  const borrowedId = Array.isArray(list) ? list[0]?.id : undefined;
  expect(borrowedId, "the backend must list a business to borrow an id from").toBeTruthy();
  await page.goto(`/producer/${borrowedId}?preview=1`);
}

test("MEH-4698 business page group-buy row shows the quantity price", async ({ page }) => {
  await openBusinessPage(page, [GROUP_BUY]);
  const line = page.getByTestId("group-buy-bulk-offer").first();
  await expect(line).toBeVisible({ timeout: 20_000 });
  // The unit sits in bidi isolates, so its order holds in a Hebrew line.
  await expect(line).toContainText(/6 \u2068?צנצנת/);
  await noInnerOverflow(page, "group-buy-bulk-offer");
  await noSideScroll(page);

  await line.scrollIntoViewIfNeeded();
  await shot(page, "business-page-whole-page");
});

// Only this PR's line is measured here: with a 200-character name the row's
// existing product-name and price lines (not part of MEH-4698) still widen the
// page, so the whole-page check stays on the realistic case above.
test("MEH-4698 the group-buy quantity line wraps a very long name and unit", async ({ page }) => {
  await openBusinessPage(page, [{ ...GROUP_BUY, product_name: LONG_NAME, unit: LONG_UNIT }]);
  const line = page.getByTestId("group-buy-bulk-offer").first();
  await expect(line).toBeVisible({ timeout: 20_000 });
  await noInnerOverflow(page, "group-buy-bulk-offer");
});
