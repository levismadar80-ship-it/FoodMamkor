import { test, expect, type Page } from "./_cloudinary-stub";
import { EXAMPLE, EXAMPLE_LINKS } from "../axe-routes";
import { expectLoaded, keepRefreshedSession, notProvisioned, openReads, sessionOf } from "./_every-page";
import { readTextScale, scaleText } from "./_text-scale";

/**
 * The words in the middle of an owner's row keep room for themselves: when the
 * row is too narrow, the buttons go to the next line, and stay inside the row.
 *
 * On 30/12/2026 the nightly run found «לא שולם» squeezed to 24 px beside
 * «אישור מסירה», on a phone with 200% text. Spec 94 opens the same page, but it
 * sees whatever bags the demo business has that night, and most nights none of
 * them waits for a payment. Here the page is answered with every kind of row.
 */

const HOUR = 3_600_000;

function bags() {
  const at = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
  const bag = (n: number, over: object) => ({
    id: `a1b2c3d4-0000-4000-8000-00000000000${n}`, offer_id: "a1b2c3d4-0000-4000-8000-0000000000f1",
    qty: 1, pickup_code: `043${n}`, status: "reserved", handed_at: null, cancelled_at: null, paid_at: null,
    created_at: at(-3), pickup_start: at(-1), pickup_end: at(1), ...over,
  });
  return [
    bag(1, { prepay: "https://example.com/pay" }),
    bag(2, { prepay: "https://example.com/pay", paid_at: at(-1) }),
    bag(3, { prepay: "https://example.com/pay", prepay_timing: "deposit" }),
    bag(4, { status: "handed", handed_at: at(-0.5) }),
  ];
}

async function openRows(page: Page) {
  await page.route((url) => url.pathname.endsWith("/producers/me/rescue/orders"), (route) => route.fulfill({ json: bags() }));
  const reads = openReads(page);
  await page.goto("/producer/dashboard/rescue");
  await expectLoaded(page, reads, "/producer/dashboard/rescue");
  const rows = page.getByTestId("rescue-order-row");
  await expect(rows).toHaveCount(4);
  return rows;
}

/** «מה להכין»: a product's words between its «הוכן» circle and its ⋮. */
function prepList() {
  const line = (n: number, name: string, over: object) => ({
    product_id: `b1b2c3d4-0000-4000-8000-00000000000${n}`, variant_id: null, name, variant_name: null,
    confirmed: 4, waiting: 0, limit: null, product_limit: null, key: String(n).repeat(64), done: 0, ...over,
  });
  const day = new Date(Date.now() + 24 * HOUR).toISOString().slice(0, 10);
  const lines = [line(1, "חלה מתוקה עם שומשום", { waiting: 2, limit: 20, product_limit: 20 }), line(2, "עוגת גבינה פירורים", {})];
  return { days: [{ day, lines, group_buys: [], bags: [] }] };
}

const SIZES = [[375, "200%"], [320, "200%"], [320, "100%"], [375, "100%"]] as const;

/** No word is broken and nothing leaves the screen, at this text size. */
async function expectWholeWords(page: Page, size: string) {
  await expect(async () => {
    await scaleText(page, size);
    const { squeezed, offscreen, overflowX } = await readTextScale(page);
    expect({ squeezed, offscreen, overflowX }).toEqual({ squeezed: [], offscreen: [], overflowX: 0 });
  }).toPass({ timeout: 8_000 });
}

const reason = notProvisioned("producer");

test.describe("a product's row in «what to prepare»", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gates on the login fixture, not on the product (as in spec 94)
  test.skip(reason !== null, reason ?? "");
  test.use({ storageState: async ({}, use) => use(sessionOf("producer")), loadGuard: "errors" });

  // Not 320px with 200% text: there the whole page may scroll sideways (spec 94 holds nothing at that size).
  for (const [width, size] of SIZES.filter(([w, s]) => w !== 320 || s !== "200%")) {
    test(`at ${width}px with ${size} text no word is broken`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      await page.route((url) => url.pathname.endsWith("/producers/me/orders/prep"), (route) => route.fulfill({ json: prepList() }));
      const reads = openReads(page);
      await page.goto("/producer/dashboard/orders");
      await expectLoaded(page, reads, "/producer/dashboard/orders");
      await expect(page.getByTestId("orders-prep-line")).toHaveCount(2);
      await expectWholeWords(page, size);
      await keepRefreshedSession(page, "producer");
    });
  }
});

// The page opens only where the rescue pages are on: the nightly job that makes the examples.
if (Object.keys(EXAMPLE_LINKS).length > 0) {
  test.describe("a rescue bag's row", EXAMPLE, () => {
    // eslint-disable-next-line playwright/no-skipped-test -- gates on the login fixture, not on the product (as in spec 94)
    test.skip(reason !== null, reason ?? "");
    test.use({ storageState: async ({}, use) => use(sessionOf("producer")), loadGuard: "errors" });

    for (const [width, size] of SIZES) {
      test(`at ${width}px with ${size} text no word is broken, and the buttons stay in the row`, async ({ page }) => {
        await page.setViewportSize({ width, height: 812 });
        const rows = await openRows(page);
        await expectWholeWords(page, size);
        const waiting = rows.first();
        const hand = await waiting.getByTestId("rescue-order-hand").boundingBox();
        const menu = await waiting.getByRole("button").last().boundingBox();
        // At 200% the two are wider than the row together, so there the menu may go under the button.
        const apart = Math.abs(hand!.y + hand!.height / 2 - (menu!.y + menu!.height / 2));
        expect(size === "200%" || apart < 4, "\"אישור מסירה\" and ⋮ on one line").toBe(true);
        const row = await waiting.boundingBox();
        expect(menu!.x, "⋮ stays inside its row").toBeGreaterThanOrEqual(row!.x - 1);
        await keepRefreshedSession(page, "producer");
      });
    }
  });
}
