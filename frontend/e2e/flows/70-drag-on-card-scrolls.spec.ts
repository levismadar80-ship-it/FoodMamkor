import { test, expect, type Page } from "./_cloudinary-stub";
import { fingerDrag } from "./_real-touch";

/**
 * Spec:     70-drag-on-card-scrolls (MEH-4300 part B)
 * Purpose:  A thumb that lands on a business card and drags up is scrolling
 *           the list. It must not open the card. On a phone most scrolls
 *           start on a card, because the cards are most of the screen.
 * Pass:     after the drag the URL is the list's, no `click` reached the page,
 *           and (Chromium) the page really scrolled.
 * Engines:  Chromium phone (`mobile`): a real touch drag over CDP, so the
 *           browser's own scroll and tap logic run. WebKit (`webkit-*`, the
 *           PW_WEBKIT run): no CDP, so the drag is DOM touch + pointer events
 *           (`domDrag`); the browser does not scroll for those, so that half
 *           checks the page's own handlers only (a `touchend` that opens the
 *           card would fail it). Native iPhone scrolling is the simulator
 *           gate's (ios-release-gate).
 * Control:  the drag starts on a card's photo area (elementFromPoint is inside a
 *           card), and in Chromium the page scrolled more than 100 px, so a
 *           drag that never happened cannot pass by "not opening".
 * History:  MEH-4300 (creation).
 */

const CARD = '[data-testid="producer-card"]';
/** How far the finger travels up the screen. */
const DRAG_PX = 320;
/** A navigation a drag triggered would have started inside this. */
const NAV_BOUND_MS = 1_500;
/** What a drag is on each engine: a real CDP touch that scrolls, or DOM events that cannot. */
const ENGINE_DRAG: Record<string, { real: boolean; scrolled: boolean }> = {
  chromium: { real: true, scrolled: true },
  webkit: { real: false, scrolled: false },
};

async function firstCardPhoto(page: Page) {
  const card = page.locator(CARD).filter({ visible: true }).nth(1);
  await expect(card, "no business card on the page — the subject is missing").toBeVisible({ timeout: 20_000 });
  await card.scrollIntoViewIfNeeded();
  // Leave room below the card for the finger to travel up.
  await page.evaluate(() => window.scrollBy(0, -120));
  // The photo's place on the card, also on a business with no photo: which
  // business is second changes every day (MEH-4467).
  const box = await card.getByTestId("producer-card-media").boundingBox();
  expect(box, "the card has no box").not.toBeNull();
  const vh = page.viewportSize()!.height;
  const y = Math.min(box!.y + box!.height / 2, vh - 120);
  return { x: box!.x + box!.width / 2, y };
}

for (const path of ["/", "/producers"]) {
  test(`${path}: a vertical drag that starts on a card scrolls and opens nothing`, async ({ page, browserName }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project (a touch device), which the product cannot move
    test.skip(!info.project.use.hasTouch, "a finger drag: touch projects only");
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
    await page.goto(path);
    const from = await firstCardPhoto(page);
    const onCard = await page.evaluate(([x, y, sel]) => !!document.elementFromPoint(x, y)?.closest(sel), [from.x, from.y, CARD] as const);
    expect(onCard, `control: the drag starts on a card (${Math.round(from.x)}, ${Math.round(from.y)})`).toBe(true);
    const url = page.url();
    const before = await page.evaluate(() => {
      (window as unknown as { __clicks: number }).__clicks = 0;
      document.addEventListener("click", () => (window as unknown as { __clicks: number }).__clicks++, true);
      return window.scrollY;
    });
    const real = await fingerDrag(page, from, -DRAG_PX);
    // eslint-disable-next-line playwright/no-wait-for-timeout -- a navigation must NOT start within the bound
    await page.waitForTimeout(NAV_BOUND_MS);
    expect(page.url(), "the drag opened a card").toBe(url);
    const after = await page.evaluate(() => ({ y: window.scrollY, clicks: (window as unknown as { __clicks: number }).__clicks }));
    expect(after.clicks, "a click reached the page from a drag").toBe(0);
    // Control, per engine (header «Engines»): Chromium got a real touch drag
    // and the browser scrolled the page; WebKit got DOM events, which never
    // scroll. Either half going wrong means the drag measured nothing.
    expect({ real, scrolled: after.y - before > 100 }, "control: how the drag was made, and whether the page scrolled").toEqual(
      ENGINE_DRAG[browserName],
    );
  });
}
