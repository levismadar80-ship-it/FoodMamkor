import type { Page } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";
import { fingerDrag } from "./_real-touch";

/**
 * «הפתיעו אותי», /surprise (Sapir 02/01/2027): one swipe for everything the
 * site sells. SwipeDeck.test.jsx and SurpriseDeck.test.jsx have the logic.
 * WHAT IT CHECKS, in a real browser:
 *  1. A finger moves the card out: right keeps it, left does not, a short
 *     drag goes back, and none of them opens the link under the finger.
 *  2. A finger that goes up on a card scrolls the page and swipes nothing.
 *  3. What was kept is there after a reload, and the card's link opens the shop.
 *  4. «התאמה אישית» puts what fits first and hides nothing.
 *  5. Home leads to it, and nothing on the phone goes wider than the screen.
 * The lists are given here: the real ones are shuffled and change by the hour.
 */
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const image_url = "https://res.cloudinary.com/demo/image/upload/bread.jpg";
const NAMES = ["לחם מחמצת", "גבינת עזים", "שמן זית", "דבש פרחי בר", "ריבת תות", "עוגיות שקדים"];
const shops = NAMES.map((name, index) => ({
  producer_id: uuid(index + 1), producer_name: `עסק ${index + 1}`, producer_slug: `shop-${index + 1}`, producer_city: "חיפה",
  products: [{ id: uuid(index + 101), name, image_url, price_min: "25", variants: [], contains_alcohol: false, is_vegan: index === 3 }],
}));
const groupBuy = (days: number) => ({ id: uuid(900 + days), title: `ארגז ירקות ${days}`, deadline: new Date(Date.now() + days * 86_400_000).toISOString(), producer_name: "המשק", city: "חיפה", price_per_unit_group: "60" });

async function open(page: Page, groupBuys: object[] = []) {
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.route(/\/api\/(events\/upcoming|experiences|rescue\/offers)\/?(\?|$)/, (route) => route.fulfill({ json: [] }));
  await page.route(/\/api\/group-buys\/?(\?|$)/, (route) => route.fulfill({ json: groupBuys }));
  await page.route(/\/api\/search\/card-products/, (route) => route.fulfill({ json: shops }));
  await page.goto("/surprise");
  await hydrated(page.getByTestId("swipe-keep"), "keep button");
}

const top = (page: Page) => page.getByTestId("swipe-card");
const place = (page: Page) => page.getByTestId("swipe-place");

/** A finger across the middle of the top card; the mouse where there is no real finger (WebKit). */
async function swipe(page: Page, dx: number) {
  const box = (await top(page).boundingBox())!;
  const from = { x: box.x + box.width / 2 - dx / 2, y: box.y + box.height / 3 };
  if (test.info().project.use.hasTouch && page.context().browser()?.browserType().name() === "chromium") {
    expect(await fingerDrag(page, from, 0, dx), "a real touch").toBe(true);
    return;
  }
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y, { steps: 12 });
  await page.mouse.up();
}

test("a finger keeps to the right, passes to the left, and a short drag goes back", async ({ page }) => {
  await open(page);
  await expect(place(page)).toContainText("1");
  const first = await top(page).locator("bdi").first().innerText();
  await swipe(page, 40);
  await expect(place(page), "a short drag swipes nothing").toHaveText(/^1\D+6$/);
  await swipe(page, 190);
  await expect(place(page)).toHaveText(/^2\D+6$/);
  await expect(page.getByTestId("liked-card")).toHaveCount(1);
  await expect(page.getByTestId("liked-card")).toContainText(first);
  await expect(page.getByTestId("swipe-card")).toHaveCount(1); // the one that left is gone
  await swipe(page, -190);
  await expect(place(page)).toHaveText(/^3\D+6$/);
  await expect(page.getByTestId("liked-card")).toHaveCount(1);
  expect(new URL(page.url()).pathname, "no drag opened a card").toBe("/surprise");
  await page.getByTestId("swipe-undo").click();
  await expect(place(page)).toHaveText(/^2\D+6$/);

  await page.reload();
  await expect(page.getByTestId("liked-card")).toContainText(first);
  await expect(place(page), "what was kept is not dealt again").toHaveText(/^1\D+5$/);
});

test("a finger going up on a card scrolls the page, and the card stays", async ({ page, browserName }, info) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the browser and the project, never on the page
  test.skip(!info.project.use.hasTouch || browserName !== "chromium", "needs a real finger: Chromium with touch");
  await page.setViewportSize({ width: 390, height: 640 });
  await open(page);
  const box = (await top(page).boundingBox())!;
  const real = await fingerDrag(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, -160);
  expect(real, "a real touch").toBe(true);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(60);
  await expect(place(page)).toHaveText(/^1\D+6$/);
});

test("the card's link opens the shop, and the page fits a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const link = top(page).getByTestId("deck-open");
  await expect(link).toHaveAttribute("href", /\/shop-\d$/);
  await link.click();
  await expect.poll(() => new URL(page.url()).pathname).toMatch(/\/shop-\d$/);
});

test("an open group buy comes second with its last day, a closed one does not come", async ({ page }) => {
  await open(page, [groupBuy(5), groupBuy(-1)]);
  await expect(place(page)).toHaveText(/^1\D+7$/);
  await page.getByTestId("swipe-pass").click();
  await expect(place(page)).toHaveText(/^2\D+7$/);
  await expect(page.getByTestId("swipe-card")).toHaveCount(1);
  await expect(top(page)).toContainText("ארגז ירקות 5");
  await expect(top(page)).toContainText(/\d\d\.\d\d/);
  await expect(top(page).getByTestId("deck-open")).toHaveAttribute("href", /\/group-buys\//);
});

test("the answers of the quiz deal what fits first, and every card stays", async ({ page }) => {
  await page.route(/\/api\/producers\/?\?.*vegan=true/, (route) => route.fulfill({ json: [{ id: uuid(4) }] }));
  await open(page);
  await page.getByTestId("surprise-match").click();
  const quiz = page.getByTestId("personal-match-sheet");
  await quiz.getByRole("radio", { name: "טבעוני" }).click();
  await quiz.getByTestId("personal-match-apply").click();
  await expect(quiz).toBeHidden();
  await expect(top(page)).toContainText(NAMES[3]);
  await expect(place(page)).toHaveText(/^1\D+6$/);
});

test("while the cards load their place is held, so nothing under them moves", async ({ page }) => {
  let answer = () => {};
  const held = new Promise<void>((resolve) => { answer = resolve; });
  await page.route(/\/api\/(events\/upcoming|experiences|group-buys|rescue\/offers)\/?(\?|$)/, (route) => route.fulfill({ json: [] }));
  await page.route(/\/api\/search\/card-products/, async (route) => { await held; await route.fulfill({ json: shops }); });
  await page.goto("/surprise");
  const quiz = page.getByTestId("surprise-match");
  await hydrated(quiz, "quiz button");
  const before = (await quiz.boundingBox())!.y;
  answer();
  await expect(top(page)).toBeVisible();
  expect(Math.abs((await quiz.boundingBox())!.y - before), "the button under the cards stays where it was").toBeLessThanOrEqual(2);
});

test("home leads here", async ({ page }) => {
  await page.goto("/");
  // ADR-046 row 4a: the very next block after the businesses, in the page and on the screen.
  const next = await page.evaluate(() => {
    const grid = document.getElementById("producers-grid")!;
    const entry = document.querySelector('[data-testid="home-surprise"]')!;
    let after = (grid.closest("section") ?? grid).nextElementSibling;
    while (after && ["TEMPLATE", "SCRIPT", "STYLE", "LINK", "NOSCRIPT"].includes(after.tagName)) after = after.nextElementSibling;
    return { isNext: after === entry, below: entry.getBoundingClientRect().top >= grid.getBoundingClientRect().bottom - 1 };
  });
  expect(next).toEqual({ isNext: true, below: true });
  await page.getByTestId("home-surprise").getByRole("link").click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/surprise");
});
