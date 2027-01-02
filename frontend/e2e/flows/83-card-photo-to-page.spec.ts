import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";
import type { Page } from "@playwright/test";

/**
 * A tapped business card's photo moves into the photo of the business page
 * (lib/use-photo-flight.js, Sapir 23/12).
 *
 * WHAT IT CATCHES. The movement needs one name on both ends in one commit. It
 * is lost, with no error, when the page commits a loader before its gallery,
 * or when an end loses its <ViewTransition>. Which card holds the name:
 * __tests__/UsePhotoFlight.test.jsx.
 *
 * HOW. document.startViewTransition is wrapped before the page's own code. At
 * `ready` the browser's own list of running animations says which parts of the
 * photo move: a pair has both an old and a new picture.
 *
 * The painted test holds the movement and compares pictures: React's 0x0
 * overlay ran every animation and showed nothing (23/12).
 *
 * NOT COVERED: how it looks (the PR's mid-movement screenshots); the map's
 * small card, which has no movement on purpose.
 */

type Run = { photo: string[]; read: boolean };
type Probe = { __runs: Run[]; __hold: boolean; __held: boolean };

async function open(page: Page, path: string, reducedMotion: "no-preference" | "reduce" = "no-preference") {
  // playwright.config.ts asks for reduced motion in every spec.
  await page.emulateMedia({ reducedMotion });
  await page.addInitScript(() => {
    localStorage.setItem("cookieConsent", "essential");
    const w = window as unknown as Probe;
    w.__runs = [];
    const start = document.startViewTransition?.bind(document);
    if (!start) return;
    document.startViewTransition = ((arg: Parameters<typeof start>[0]) => {
      const transition = start(arg);
      const run: Run = { photo: [], read: false };
      w.__runs.push(run);
      transition.ready.then(() => {
        const parts = document.getAnimations().map((a) => (a.effect as KeyframeEffect).pseudoElement ?? "");
        run.photo = [...new Set(parts.filter((p) => p.includes("business-photo-")).map((p) => p.replace(/\(.*/, "")))].sort();
        run.read = true;
        if (!w.__hold) return;
        for (const a of document.getAnimations()) {
          // One that follows the scroll (the top bar's fade) has no time to set, and throws.
          if (a.timeline !== document.timeline) continue;
          if (Number(a.effect?.getTiming().duration) < 1) continue; // React's own switches
          a.pause();
          a.currentTime = 60;
        }
        w.__held = true;
      }, () => { run.photo = ["skipped"]; run.read = true; });
      return transition;
    }) as typeof document.startViewTransition;
  });
  await page.goto(path, { waitUntil: "load" });
  // A tap before React runs the card is a plain link: a new page, no movement.
  await hydrated(photoCards(page).filter({ visible: true }).first().getByTestId("producer-card-media"), "first card's photo");
}

const runs = (page: Page) => page.evaluate(() => (window as unknown as Probe).__runs);

/** Cards whose photo is a photo, not the category icon that stands in for one. */
const photoCards = (page: Page) => page.getByTestId("producer-card").filter({ has: page.locator("[data-card-photo]") });

const PAIR = ["::view-transition-group", "::view-transition-new", "::view-transition-old"];

test.beforeEach(async ({ page }) => {
  // The page holds a 44px line for Google's rating and closes it when there is
  // none (GoogleRatingLine.jsx). Left open here: that jump is not this spec's.
  await page.route("**/producers/*/google-rating", () => {});
  await page.goto("about:blank");
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the browser engine, which the product cannot move
  test.skip(!(await page.evaluate(() => "startViewTransition" in document)), "a browser without the API opens the page at once");
});

for (const [way, target] of [
  ["photo", '[data-testid="producer-card-media"]'],
  ["name", "h3"],
] as const) {
  test(`a tap on the card's ${way} moves its photo into the page`, async ({ page }) => {
    await open(page, "/producers");
    const card = photoCards(page).first();
    await card.locator(target).first().click();
    await expect(page.locator('[data-business-photo="gallery"]').filter({ visible: true })).toHaveCount(1);
    await expect.poll(async () => (await runs(page)).at(-1)?.photo).toEqual(PAIR);
    expect(await runs(page), "one movement per tap").toHaveLength(1);
  });
}

// The stub's photo is one black pixel, and the page's gallery is black behind
// it: black moving over black changed nothing in the picture, and the nightly
// iPhone run failed on it (25/12) while Safari did paint the photo. A photo with
// two colours looks different in the moving box and in the page.
const TWO_COLOURS = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="#c33"/><circle cx="600" cy="450" r="300" fill="#fc3"/></svg>';

test("the photo is painted while it moves", async ({ page }) => {
  await page.route(/\/_next\/image\?|res\.cloudinary\.com|img\.mehamakor\.co\.il/, (route) =>
    route.fulfill({ status: 200, contentType: "image/svg+xml", body: TWO_COLOURS }));
  await open(page, "/producers");
  await page.evaluate(() => { (window as unknown as Probe).__hold = true; });
  await photoCards(page).first().getByTestId("producer-card-media").click();
  await page.waitForFunction(() => (window as unknown as Probe).__held);
  // Same held moment with and without the overlay: equal pictures mean the
  // browser painted nothing, and the reader sees a hole where the photo was.
  // The page must stand still first, or a late image makes the difference.
  let moving = await page.screenshot();
  await expect.poll(async () => {
    const before = moving;
    moving = await page.screenshot();
    return before.equals(moving);
  }).toBe(true);
  // Control: can this engine's screenshot show the overlay at all? A full-screen
  // colour on it must change the picture. In WebKit the two pictures were equal
  // (nightly run 51531886656), which alone cannot tell «not painted» from «not
  // in the screenshot». !important also beats React's 0x0, so the colour does
  // not depend on the rule under test.
  const control = await page.addStyleTag({ content: "::view-transition { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; background: rgb(255, 0, 0) !important; }" });
  const overlayInPicture = !(await page.screenshot()).equals(moving);
  await control.evaluate((el) => (el as HTMLElement).remove());
  await expect.poll(async () => (await page.screenshot()).equals(moving), { message: "control: without the colour the held picture is back" }).toBe(true);
  // eslint-disable-next-line playwright/no-skipped-test -- WebKit only, and only when the control shows the picture cannot answer
  test.skip(test.info().project.name.startsWith("webkit") && !overlayInPicture, "even a full-screen colour on the overlay is not in this engine's screenshot, so the picture cannot tell");
  expect(overlayInPicture, "control: the overlay is in the screenshot").toBe(true);
  await page.addStyleTag({ content: "::view-transition { visibility: hidden; }" });
  expect((await page.screenshot()).equals(moving), "the moving photo is on screen").toBe(false);
});

test("Back returns to the list at once, with no movement", async ({ page }) => {
  await open(page, "/producers");
  await photoCards(page).first().getByTestId("producer-card-media").click();
  await expect.poll(async () => (await runs(page)).at(-1)?.photo).toEqual(PAIR);
  await page.goBack();
  await expect(photoCards(page).first()).toBeVisible();
  expect(await runs(page)).toHaveLength(1);
});

test("the way back by a link moves nothing either", async ({ page }) => {
  await open(page, "/");
  await photoCards(page).filter({ visible: true }).first().getByTestId("producer-card-media").click();
  await expect.poll(async () => (await runs(page)).at(-1)?.photo).toEqual(PAIR);
  await page.locator('header a[href="/"]').filter({ visible: true }).first().click();
  await expect(photoCards(page).filter({ visible: true }).first()).toBeVisible();
  // The kept list must not still hold the name of the card tapped before.
  await expect.poll(async () => (await runs(page)).every((r) => r.read)).toBe(true);
  expect((await runs(page)).slice(1).flatMap((r) => r.photo)).toEqual([]);
});

test("reduced motion: the page opens with no movement", async ({ page }) => {
  await open(page, "/producers", "reduce");
  await photoCards(page).first().getByTestId("producer-card-media").click();
  await expect(page.locator('[data-business-photo="gallery"]').filter({ visible: true })).toHaveCount(1);
  expect(await runs(page)).toEqual([]);
});
