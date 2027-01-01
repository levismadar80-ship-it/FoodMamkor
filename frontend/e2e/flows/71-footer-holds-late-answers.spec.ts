import { test, expect, type Page, type Route } from "./_cloudinary-stub";
import { layoutSettled } from "./_layout-settled";

/**
 * Spec:     71-footer-holds-late-answers
 * Purpose:  MEH-4624: a block that arrives after a network answer
 *           takes its room beforehand, so the footer does not jump. The
 *           shift failed the load guard (CLS > 0.1, flows/_load-guard.ts) now
 *           and then on CI, because the answer lands more than 500 ms after the
 *           last input and the browser no longer excuses the shift.
 *             · /owner-invite: the three steps (address, code, password and
 *               consent) each open below the button after something the visitor
 *               waits for: the answer to «שליחת קוד אימות» (+114 px), the render
 *               after the sixth digit (+232 px), the refusal line (+36 px).
 * Touches:  POST /auth/owner-invite/open, POST /auth/owner-invite/email-code,
 *           all route-mocked. The two answers that matter are HELD by the test
 *           and released after the page has been still for a while, which is
 *           what a slow backend does, deterministically.
 * Does NOT: assert Hebrew copy (data-testid locators only), or what the answers
 *           say (46-owner-invite owns that).
 * History:  MEH-4624 (creation; the settle before each read, 17/12).
 *
 * The measurement is the footer's top in DOCUMENT coordinates (so a scroll does
 * not count), before and after the answer. A footer that stays put moves 0; the
 * bug moved it by the height of the block that arrived. The tolerance is 24 px:
 * the band and the block are measured at 393 px, and a longer line on a narrower
 * phone differs by a few pixels, which the load guard's CLS limit absorbs.
 *
 * The footer is read only after its box has been still for ten frames
 * (layoutSettled), never in the frame the step arrived. The suite runs with
 * reducedMotion "reduce", and globals.css (MEH-788) then gives every element a
 * 0.01 ms transition. When the band's class changes, Chromium starts a height
 * transition from the old value; a read in that same frame gets the old band
 * height and so a footer +114 px lower, two frames later it is back (measured
 * 17/12 at 1440 px: 1475 in the commit frame, 1361 after two frames, no
 * layout-shift entry, so nothing was painted). A real shift does not settle
 * back: on staging's code the footer stays 114 px lower after the settle.
 */

const TOKEN = "t".repeat(32);
const SLOW_MS = 800; // past the 500 ms the browser excuses after input
const FOOTER_TOLERANCE_PX = 24;

const footerTop = async (page: Page): Promise<number> => {
  await layoutSettled(page.locator("footer"));
  return page.evaluate(() => {
    const footer = document.querySelector("footer");
    if (!footer) throw new Error("no footer on the page");
    return footer.getBoundingClientRect().top + window.scrollY;
  });
};

/** A promise the test resolves by hand, to hold one network answer. */
function gate(): { held: Promise<void>; release: () => void } {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { held, release };
}

test.describe("MEH-4624 — /owner-invite: the steps below the button", () => {
  test("a late answer, and each step after it, open without moving the footer", async ({ page }) => {
    // Long enough that the content passes the screen: while main is held at
    // one screen's height (layout.js, min-h-svh) nothing below it moves.
    const longLine = "עסק בדיקה אוטומטי ".repeat(40);
    await page.route("**/api/auth/owner-invite/open", (route: Route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          producer_name: "מחלבת הבדיקה",
          email: null,
          will_publish: true,
          state: "hidden",
          requires_farmer_declaration: false,
          preview: { name: "מחלבת הבדיקה", city: "תל אביב", short_description: longLine, image: null },
        }),
      }),
    );
    await page.route("**/api/auth/check-password", (route: Route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, failures: [] }) }),
    );
    const sendAnswer = gate();
    await page.route("**/api/auth/owner-invite/email-code", async (route: Route) => {
      await sendAnswer.held;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ detail: "ok" }) });
    });
    const acceptAnswer = gate();
    await page.route("**/api/auth/owner-invite/accept", async (route: Route) => {
      await acceptAnswer.held;
      await route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ detail: "צריך לבקש קוד אימות ולהזין אותו." }) });
    });
    const moved = async (label: string, since: number): Promise<void> => {
      const now = await footerTop(page);
      expect(Math.abs(now - since), `the footer moved ${now - since}px: ${label}`).toBeLessThanOrEqual(FOOTER_TOLERANCE_PX);
    };
    try {
      await page.goto(`/he/owner-invite/${TOKEN}`);
      await expect(page.getByTestId("owner-invite-ready")).toBeVisible({ timeout: 15_000 });
      await page.getByTestId("owner-invite-email").fill("owner@example.com");
      await page.getByTestId("owner-invite-send-code").click();
      await expect(page.getByTestId("owner-invite-code")).toHaveCount(0);
      // eslint-disable-next-line playwright/no-wait-for-timeout -- the elapsed time is the condition under test: a shift within 500 ms of input is excused by the browser (hadRecentInput), so the answer must land later, as a slow backend makes it
      await page.waitForTimeout(SLOW_MS);
      const start = await footerTop(page);

      sendAnswer.release();
      await expect(page.getByTestId("owner-invite-code")).toBeVisible({ timeout: 15_000 });
      await moved("the code field arrived", start);

      await page.getByTestId("owner-invite-code").fill("000000");
      await expect(page.getByTestId("owner-invite-password")).toBeVisible();
      await moved("password and consent arrived", start);

      await page.getByTestId("owner-invite-password").fill("Passw0rd!xyz123");
      await page.getByTestId("owner-invite-consent").check();
      await page.getByTestId("owner-invite-submit").click();
      // eslint-disable-next-line playwright/no-wait-for-timeout -- the elapsed time is the condition under test: a shift within 500 ms of input is excused by the browser (hadRecentInput), so the answer must land later, as a slow backend makes it
      await page.waitForTimeout(SLOW_MS);
      acceptAnswer.release();
      await expect(page.getByTestId("owner-invite-error")).toBeVisible({ timeout: 15_000 });
      await moved("the refusal line arrived", start);
    } finally {
      sendAnswer.release(); // never leave a held route pending past a failed step
      acceptAnswer.release();
    }
  });
});
