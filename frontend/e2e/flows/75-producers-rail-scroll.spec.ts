import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";
import { scrollPage } from "./_scroll-page";

/**
 * MEH-3080 (Sapir 15/12, card «נעלמת למטה, חוזרת למעלה»): on the phone the
 * category rail of /producers leaves on a scroll down and comes back on a
 * scroll up, moved by a transform only, so the list below never jumps.
 */
test.describe("/producers phone category rail", () => {
  test("leaves on a scroll down, returns on a scroll up, never moves the list", async ({ page }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- the rail is sticky on phones only
    test.skip(info.project.name === "desktop", "phone layout");
    await page.goto("/producers");
    const rail = page.getByTestId("producers-sticky-controls");
    await hydrated(rail.getByRole("button").first(), "category rail");
    const offset = () => rail.evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42);
    // The list's place in the page, not on screen: a rail that left the flow would move it up.
    const card = page.locator('[data-testid="producer-card"]').first();
    const listTop = () => card.evaluate((el) => Math.round(el.getBoundingClientRect().top + window.scrollY));
    const before = await listTop();

    await scrollPage(page, 700);
    await expect.poll(offset, { message: "the rail moves up out of view" }).toBeLessThan(-20);
    expect(await listTop(), "the list did not move").toBe(before);

    await scrollPage(page, -200);
    await expect.poll(offset, { message: "the rail comes back on a scroll up" }).toBe(0);
  });
});
