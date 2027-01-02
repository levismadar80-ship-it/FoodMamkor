import { test, expect } from "./_cloudinary-stub";

/**
 * Spec:     104-list-bar-has-room (MEH-4821, Sapir 02/01/2027)
 * Purpose:  On a phone, the order and the view stand clear of what is above them
 *           and of the first card below, and end on the cards' edge, on every
 *           list of businesses. The first run found a second page,
 *           /producers/diet, 4px apart.
 * Why:      on home they touched both for two days: the margins were set for
 *           another frame, and each screen's check looked inside the controls.
 * Closest:  102-top-bottom-bars-match measures the site's bars, not a list's.
 */

/** The smallest step between two parts (DESIGN.md: 8px). */
const ROOM = 8;

test.beforeEach(({}, info) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move: the view switch is drawn on a phone only
  test.skip(info.project.name !== "mobile", "the phone project only");
});

for (const route of ["/", "/producers", "/producers/bread", "/producers/bread/haifa", "/producers/diet/vegan"]) {
  test(`${route}: nothing touches the list's controls`, async ({ page }) => {
    await page.goto(route);
    const controls = page.getByTestId("list-view-switch").filter({ visible: true }).first().locator("xpath=..");
    await expect(page.getByTestId("producer-card").filter({ visible: true }).first()).toBeVisible();
    await expect(controls).toBeVisible();
    const room = await controls.evaluate((el) => {
      const own = el.getBoundingClientRect();
      const bar = el.parentElement!;
      const others = [...document.querySelectorAll("main a, main button, main p, main h1, main h2, main img, main span")]
        .filter((o) => !bar.contains(o) && !o.contains(bar) && o.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !o.closest(".sr-only"))
        .map((o) => o.getBoundingClientRect())
        .filter((r) => r.width > 1 && r.height > 1 && r.right > own.left && r.left < own.right);
      return {
        above: own.top - Math.max(...others.filter((r) => r.bottom <= own.top + 2).map((r) => r.bottom)),
        below: Math.min(...others.filter((r) => r.top >= own.bottom - 2).map((r) => r.top)) - own.bottom,
      };
    });
    expect(Math.round(room.above), "room above").toBeGreaterThanOrEqual(ROOM);
    expect(Math.round(room.below), "room below").toBeGreaterThanOrEqual(ROOM);
    const picture = (await controls.locator("svg").filter({ visible: true }).last().boundingBox())!;
    // The row under the controls only: a sideways row elsewhere on home runs past the screen.
    const cards = await page.getByTestId("producer-card").filter({ visible: true }).evaluateAll((all, top) => {
      const below = all.map((card) => card.getBoundingClientRect()).filter((box) => box.top >= top);
      const row = Math.min(...below.map((box) => box.top));
      return Math.min(...below.filter((box) => box.top < row + 8).map((box) => box.left));
    }, picture.y);
    expect(Math.abs(picture.x - cards), "the last picture is on the cards' edge").toBeLessThanOrEqual(4);
  });
}
