import { test, expect, type Page } from "./_cloudinary-stub";

/**
 * MEH-1771 → MEH-2186 → MEH-4074 — «when» is easy to find on the phone home.
 *
 * It began as a weekday filter that asked for a city first. One «מתי?»
 * question replaced it: «היום · מחר · תאריך אחר», first in the «סינון» panel,
 * with no city needed. What this spec guards is what it always did:
 *
 *   1. the question is reachable and enabled without a city
 *   2. a pick filters, lands in the URL and shows one removable tag
 *   3. clearing it drops the date and keeps the city
 *   4. a weekday link shared before the change still shows and clears its day
 *
 * NO MOCKS (e2e/CLAUDE.md, MEH-417): every state is a function of the URL and
 * the control, never of what the live catalog contains.
 *
 * Mobile only, at 390px, gated on the static project identity (testing.md:
 * never on the element under test).
 */

const CITY = "חיפה";
const DAY = "שישי";

test.use({ viewport: { width: 390, height: 844 } });

// Counted before any strict locator runs: during a client-side transition two
// page trees briefly co-mount (MEH-1792), and toHaveCount waits that out while
// still failing at 0 and at a permanent 2.
async function openPanel(page: Page) {
  const trigger = page.getByTestId("home-hero-filter-button");
  await expect(trigger).toBeVisible({ timeout: 15_000 });
  await trigger.click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).getByTestId("order-date")).toHaveCount(1, { timeout: 15_000 });
}
const panel = (page: Page) => page.locator("#filter-sheet-panel");
const today = (page: Page) => panel(page).getByTestId("order-date").getByRole("radio").first();
const param = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);

test.describe("«מתי?» discoverability (390px)", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "mobile viewport spec");
  });

  test("without a city: three enabled choices, the first thing in the panel, none picked", async ({ page }) => {
    await page.goto("/");
    await openPanel(page);
    const choices = panel(page).getByTestId("order-date").getByRole("radio");
    await expect(choices).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      await expect(choices.nth(i)).toBeEnabled();
      await expect(choices.nth(i)).not.toBeChecked();
    }
    // First: above every switch, and on screen without a scroll.
    // Both places are read in one step: a switch that React replaced between
    // two separate reads had no box, and the test died on null (burn-in, 23/12).
    await expect
      .poll(() =>
        panel(page).evaluate((el) => {
          const when = el.querySelector('[data-testid="order-date"]');
          const firstSwitch = el.querySelector('[role="switch"]');
          if (!when || !firstSwitch) return "missing";
          return when.getBoundingClientRect().y < firstSwitch.getBoundingClientRect().y ? "above" : "below";
        }),
      )
      .toBe("above");
    await expect(panel(page).getByTestId("order-date")).toBeInViewport();
  });

  test("a pick filters with no city, and its tag clears it", async ({ page }) => {
    await page.goto("/");
    await openPanel(page);
    await panel(page).getByRole("radio", { name: "היום" }).click();
    await expect(today(page)).toBeChecked();
    await expect(page).toHaveURL(/available_on=\d{4}-\d{2}-\d{2}/);
    await expect(page.getByRole("dialog"), "no second dialog asks for a town").toHaveCount(1);

    await page.keyboard.press("Escape");
    const tag = page.locator("#main-content").getByTestId("home-active-filter-when");
    await expect(tag).toHaveCount(1);
    await tag.click();
    await expect(tag).toHaveCount(0);
    expect(param(page, "available_on")).toBeNull();
  });

  test("clearing the date keeps the city", async ({ page }) => {
    await page.goto(`/?city=${encodeURIComponent(CITY)}`);
    await openPanel(page);
    await panel(page).getByRole("radio", { name: "מחר" }).click();
    await expect(page).toHaveURL(/available_on=/);
    await panel(page).getByTestId("order-date-clear").click();
    await expect.poll(() => param(page, "available_on")).toBeNull();
    expect(param(page, "city")).toBe(CITY);
  });

  test("a weekday link shared before «מתי?» shows its day and can be cleared", async ({ page }) => {
    await page.goto(`/?city=${encodeURIComponent(CITY)}&day=${encodeURIComponent(DAY)}`);
    const tag = page.locator("#main-content").getByTestId("home-active-filter-days");
    await expect(tag).toHaveCount(1, { timeout: 15_000 });
    await expect(tag).toContainText(DAY);
    await tag.click();
    await expect.poll(() => param(page, "day")).toBeNull();
    expect(param(page, "city")).toBe(CITY);
  });
});
