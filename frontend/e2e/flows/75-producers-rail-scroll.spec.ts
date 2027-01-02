import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";
import { scrollPage } from "./_scroll-page";

/**
 * MEH-4821 (Sapir 31/12: the categories were not always pinned): on the phone
 * the category rail of /producers stays under the header in both directions, as
 * on home, and the list below never jumps. Until then it left on a scroll down
 * (MEH-3080, 15/12).
 */
test.describe("/producers phone category rail", () => {
  test("stays pinned on a scroll down and up, never moves the list", async ({ page }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- the rail is sticky on phones only
    test.skip(info.project.name === "desktop", "phone layout");
    await page.goto("/producers");
    const rail = page.getByTestId("producers-sticky-controls");
    await hydrated(rail.getByRole("button").first(), "category rail");
    // Where it is on screen and whether a finger there would reach it.
    const place = () => rail.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(innerWidth / 2, r.top + r.height / 2);
      return { top: Math.round(r.top), onTop: !!hit && el.contains(hit) };
    });
    // The list's place in the page, not on screen: a rail that left the flow would move it up.
    const card = page.locator('[data-testid="producer-card"]').first();
    const listTop = () => card.evaluate((el) => Math.round(el.getBoundingClientRect().top + window.scrollY));
    const before = await listTop();

    await scrollPage(page, 700);
    await expect.poll(place, { message: "the rail is pinned after a scroll down" }).toMatchObject({ onTop: true });
    const pinned = await place();
    expect(await listTop(), "the list did not move").toBe(before);

    await scrollPage(page, -200);
    await expect.poll(place, { message: "the rail is at the same place after a scroll up" }).toEqual(pinned);
    await scrollPage(page, 400);
    await expect.poll(place, { message: "and after another scroll down" }).toEqual(pinned);
  });
});
