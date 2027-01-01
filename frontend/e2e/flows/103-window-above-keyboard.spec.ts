import { test, expect, type Page } from "./_cloudinary-stub";
import { israelDayPlus, pickDay } from "./_delivery-days-shared";

/**
 * MEH-4467: a window with fields while the phone's keyboard stays open.
 *
 * HOW. No browser here draws a keyboard, so the page is given the visual
 * viewport of a real Galaxy S25 (645px, 352px above the keys) and of the same
 * phone on its side. What is checked is the browser's own scroll to a field
 * that gets focus while the height does not change: with «Next», and when a
 * refused send jumps to the wrong field. Nothing is sent.
 *
 * NOT COVERED: how iOS moves its page by itself. That is measured on a real
 * iPhone (docs in the PR).
 */
const API = process.env.E2E_API_URL || "";
const LOCAL_BACKEND = /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(API);
const KEYS = 293;

test.describe("a window above the phone's keyboard", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page: only a PR run's local backend carries the order-taking business
  test.skip(!LOCAL_BACKEND, "needs the PR run's local backend (E2E_API_URL); staging has no business that takes orders");

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 645 });
    await page.addInitScript(() => {
      localStorage.setItem("cookieConsent", "essential");
      const seen = Object.assign(new EventTarget(), { keys: 0, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1 });
      Object.defineProperties(seen, { height: { get: () => window.innerHeight - seen.keys }, width: { get: () => window.innerWidth } });
      Object.defineProperty(window, "visualViewport", { value: seen });
    });
    await page.goto("/order-journey-demo");
    await page.getByTestId("order-add").first().click();
    await expect(page.getByTestId("order-bar-open")).toBeInViewport();
    await page.getByTestId("order-bar-open").click();
    await expect(page.getByTestId("order-sheet-name")).toBeVisible();
  });

  test("every field reached with «Next» is in sight, and so is the send button", async ({ page }) => {
    await page.getByTestId("order-sheet-name").focus();
    await keyboard(page, KEYS);
    for (const step of ["Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab"]) {
      await page.keyboard.press(step);
      expect(await focused(page), `after ${step}`).toEqual({ inSight: true, over: [] });
      await expect(page.getByTestId("order-sheet-send")).toBeVisible();
      expect(await bottomOf(page, "order-sheet-send")).toBeLessThanOrEqual(645 - KEYS);
    }
    await keyboard(page, 0);
    await expect.poll(() => bottomOf(page, "order-sheet"), "back at the screen's edge, once its slide ends").toBe(645);
  });

  test("a refused send jumps to a field in sight", async ({ page }) => {
    await pickDay(page.getByTestId("order-sheet"), israelDayPlus(2));
    await page.getByTestId("order-sheet-slot").getByRole("radio").first().click();
    await expect(page.getByTestId("order-sheet-send")).toBeEnabled();
    await page.getByTestId("order-sheet-phone").focus();
    await keyboard(page, KEYS);
    await page.getByTestId("order-sheet-send").click();
    await expect(page.getByTestId("order-sheet-name")).toBeFocused(); // empty, so the browser goes back up to it
    expect(await focused(page)).toEqual({ inSight: true, over: [] });
  });

  test("turned on its side, the field is still in sight", async ({ page }) => {
    await page.getByTestId("order-sheet-name").focus();
    await keyboard(page, KEYS);
    await page.setViewportSize({ width: 780, height: 360 });
    await keyboard(page, 200);
    expect(await focused(page)).toEqual({ inSight: true, over: [] });
    await page.keyboard.press("Tab");
    expect(await focused(page)).toEqual({ inSight: true, over: [] });
    await page.setViewportSize({ width: 360, height: 645 });
    await keyboard(page, 0);
    await expect.poll(() => bottomOf(page, "order-sheet"), "back at the screen's edge, once its slide ends").toBe(645);
  });
});

/** The keyboard takes `keys` pixels of the screen; resolves once it is drawn. */
async function keyboard(page: Page, keys: number): Promise<void> {
  await page.evaluate(async (px) => {
    Object.assign(window.visualViewport!, { keys: px });
    window.visualViewport!.dispatchEvent(new Event("resize"));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  }, keys);
}

const bottomOf = (page: Page, id: string) => page.getByTestId(id).evaluate((el) => Math.round(el.getBoundingClientRect().bottom));

/**
 * Where the control with focus is: above the keys, and with nothing drawn over
 * its two edges. Line by line: a link inside a sentence can break over two
 * lines, and the middle of the box around both is the sentence, not the link.
 * `over` names what covers it, so a red run says which two elements meet.
 */
const focused = (page: Page) => page.evaluate(() => {
  const field = document.activeElement!;
  const box = field.getBoundingClientRect();
  const called = (el: Element | null) => el?.getAttribute("data-testid") ?? el?.outerHTML.slice(0, 80) ?? "nothing";
  const over = [...field.getClientRects()]
    .flatMap((line) => [line.top + 3, line.bottom - 3].map((y) => document.elementFromPoint(line.left + line.width / 2, y)))
    .filter((el) => !el || !(field.contains(el) || el.contains(field)))
    .map((el) => `${called(el)} over ${called(field)}`);
  return { inSight: box.top >= 0 && box.bottom <= window.visualViewport!.height + 1, over };
});
