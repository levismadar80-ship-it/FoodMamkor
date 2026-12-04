import { test, expect, type Page, type Locator } from "./_cloudinary-stub";
import { layoutSettled } from "./_layout-settled";

/**
 * Spec:     card-badge-tap (MEH-4162)
 * Purpose:  a tap on a card's photo just beside a badge pill opens the
 *           business page, and a tap on the pill itself still opens its
 *           explanation.
 *
 *           Measured on prod 04/12 (iPhone 13, WebKit and Chromium, «דבש
 *           הרמה» on the home grid): the badge buttons carried `.tap-area`
 *           (MEH-3827), an invisible 44×44 ::before around a ~20px pill. Over
 *           a row of pills that is a 44px band across the bottom of the photo.
 *           A tap there opened the badge popover, the next one closed it, and
 *           so on: 4 taps, no business page. Sapir: «לחצתי על הדבש איזה 4
 *           פעמים עד שהצלחתי להיכנס לדף».
 *
 *           The tap lands 6px above the pill's DRAWN top: inside the old 44px
 *           band (12px above a 20px pill), outside the pill. Old code: the
 *           badge button takes it → no navigation → red.
 *
 * Gate:     the `mobile` project only (touch). The data is the target's own
 *           catalog (no mocks, e2e/CLAUDE.md); a catalog with no badged card
 *           FAILS, it does not skip — every seeded verified or new business
 *           carries a badge, and a guard that skips on a missing subject can
 *           never go red (testing.md, MEH-1619).
 */

const ABOVE_PILL_PX = 6;

async function firstBadgedCard(page: Page): Promise<{ card: Locator; pill: Locator }> {
  await page.goto("/producers");
  const cards = page.locator('[data-testid="producer-card"]').filter({ visible: true });
  await expect(cards.first()).toBeVisible({ timeout: 20_000 });
  const badged = cards.filter({ has: page.locator('[data-testid="card-badge-strip"] button[data-badge]') });
  await expect(badged.first(), "no card with a badge on /producers — the subject of this spec is missing").toBeVisible({ timeout: 15_000 });
  const card = badged.first();
  // The drawn pill is the button's first child span (BadgeRow.jsx).
  const pill = card.locator('[data-testid="card-badge-strip"] button[data-badge] > span').first();
  // Put the PILL mid-screen, clear of the BottomNav pill and the chat
  // launcher, then measure only once nothing moves (MEH-3449).
  await pill.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await layoutSettled(card);
  return { card, pill };
}

test.describe("card badge tap (MEH-4162)", () => {
  test.beforeEach(({}, testInfo) => {
    // eslint-disable-next-line playwright/no-skipped-test -- touch taps exist only in the mobile project; gated on the project name, which the product cannot move
    test.skip(testInfo.project.name !== "mobile", "touch tap: mobile project only");
  });

  test("a tap on the photo just above a badge opens the business page", async ({ page }) => {
    const { pill } = await firstBadgedCard(page);
    const box = await pill.boundingBox();
    expect(box, "badge pill has no box").not.toBeNull();
    const x = box!.x + box!.width / 2;
    const y = box!.y - ABOVE_PILL_PX;
    // What a finger there hits must be the photo link, not a badge button.
    const hit = await page.evaluate(([px, py]) => {
      const el = document.elementFromPoint(px, py);
      const ctl = el?.closest("a, button");
      return ctl ? `${ctl.tagName}${(ctl as HTMLElement).dataset.badge ? `[badge=${(ctl as HTMLElement).dataset.badge}]` : ""}` : "none";
    }, [x, y]);
    expect(hit, `tap ${ABOVE_PILL_PX}px above the pill hit ${hit}`).toBe("A");
    const start = page.url();
    await page.touchscreen.tap(x, y);
    await expect.poll(() => page.url(), { timeout: 15_000 }).not.toBe(start);
    expect(new URL(page.url()).pathname).not.toMatch(/\/producers\/?$/);
  });

  test("a tap on the badge pill itself opens its explanation and stays", async ({ page }) => {
    const { pill } = await firstBadgedCard(page);
    const box = await pill.boundingBox();
    expect(box, "badge pill has no box").not.toBeNull();
    const start = page.url();
    await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await expect(page.locator('[data-testid^="badge-tooltip"]').filter({ visible: true }).first()).toBeVisible({ timeout: 5_000 });
    expect(page.url()).toBe(start);
  });
});
