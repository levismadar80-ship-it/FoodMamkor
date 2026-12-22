import { expect, test } from "./_cloudinary-stub";
import type { Page } from "@playwright/test";
import { expectSeen } from "./_seen";
import { hydrated } from "./_hydrated";

/**
 * Module:   67-presence-check
 * Purpose:  The free presence check on /join/check (MEH-4407) from the intro
 *           to the result, for the three gap counts of the 5-state rule:
 *           many gaps (worst answers), one gap, none (best answers), and the
 *           back button between questions, and the phone's own Back.
 * Does NOT: re-check the score arithmetic (__tests__/presence-check.test.js
 *           does) or call any API: the quiz runs in the browser.
 * Related:  components/join/PresenceCheck.jsx · components/join/PresenceResult.jsx.
 * History:  MEH-4407 (creation); v2 13/12: ten questions, a verdict line per
 *           part, the /join draft card's request link, the share page
 *           and its preview image. 21/12: the photos question, and with
 *           #6988 the mentions question (twelve, train 19).
 */

const QUESTION_COUNT = 12;
const GAP_COUNT_ALL = 11;
const STRENGTH_COUNT_ALL = 11;
const PARTS = ["found", "order", "trust"];

/** Answer every question with its first ("best") or last ("worst") option, `override` by question id. */
async function answerAll(page: Page, pick: "first" | "last", override: Record<string, string> = {}) {
  const start = page.getByTestId("presence-start");
  await hydrated(start, "presence start button");
  await start.click();
  for (let i = 1; i <= QUESTION_COUNT; i += 1) {
    const question = page.getByTestId("presence-question");
    await expect(page.getByTestId("presence-progress")).toHaveAttribute("data-current", String(i));
    const id = await question.getAttribute("data-question");
    const answers = question.locator('[data-testid^="presence-answer-"]');
    const target = id && override[id]
      ? question.getByTestId(`presence-answer-${override[id]}`)
      : pick === "first" ? answers.first() : answers.last();
    await target.click();
  }
  await expectSeen(page.getByTestId("presence-score"), "presence score");
}

test.describe("presence check (/join/check)", () => {
  test("worst answers: score 0, every gap with its free fill, signup CTA", async ({ page }) => {
    await page.goto("/he/join/check");
    // «never» / «none», not the last answers: «no reviews yet» and «no Google
    // profile» are neither a gap nor a strength.
    await answerAll(page, "last", { replies: "never", photos: "none" });
    await expect(page.getByTestId("presence-score-value")).toHaveText("0");
    await expect(page.getByTestId("presence-score")).toHaveAttribute("data-band", "weak");
    await expect(page.getByTestId("presence-gap")).toHaveCount(GAP_COUNT_ALL);
    await expect(page.getByTestId("presence-gap").first()).toHaveAttribute("data-fill", "orders");
    for (const part of PARTS) {
      await expect(page.getByTestId(`presence-verdict-${part}`)).not.toBeEmpty();
    }
    // «no time?» goes to the same request form as the /join draft card.
    await expect(page.getByTestId("presence-help-request")).toHaveAttribute("href", /\/recommend\?mine=1$/);
    await expect(page.getByTestId("presence-strengths")).toHaveCount(0);
    await expect(page.getByTestId("presence-cta")).toHaveAttribute("href", /\/register\/producer$/);
    await expect(page.getByTestId("presence-cta-top")).toHaveAttribute("href", /\/register\/producer$/);
  });

  test("one gap: only WhatsApp ordering is missing", async ({ page }) => {
    await page.goto("/he/join/check");
    await answerAll(page, "first", { ordering: "whatsapp" });
    await expect(page.getByTestId("presence-score-value")).toHaveText("91");
    await expect(page.getByTestId("presence-gap")).toHaveCount(1);
    await expect(page.getByTestId("presence-gap")).toHaveAttribute("data-fill", "orders");
    await expect(page.getByTestId("presence-strengths").locator("li")).toHaveCount(STRENGTH_COUNT_ALL - 1);
  });

  test("best answers: 100, no gaps, the no-gaps line instead of the list", async ({ page }) => {
    await page.goto("/he/join/check");
    await answerAll(page, "first");
    await expect(page.getByTestId("presence-score-value")).toHaveText("100");
    await expect(page.getByTestId("presence-gap")).toHaveCount(0);
    await expectSeen(page.getByTestId("presence-no-gaps"), "no-gaps line");
    await expect(page.getByTestId("presence-strengths").locator("li")).toHaveCount(STRENGTH_COUNT_ALL);

    // Share sends the score link, without the /he prefix (the final URL, no redirect).
    await page.evaluate(() => {
      (window as unknown as { __opened: string[] }).__opened = [];
      window.open = (url) => {
        (window as unknown as { __opened: string[] }).__opened.push(String(url));
        return null;
      };
    });
    await page.getByTestId("presence-share").click();
    const opened = await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
    expect(opened).toHaveLength(1);
    const shared = decodeURIComponent(new URL(opened[0]).searchParams.get("text") ?? "");
    expect(shared).toMatch(/\/join\/check\/s\/100$/);
    expect(shared).not.toContain("/he/");
  });

  test("the shared link: the check itself, noindex, a preview image of the score", async ({ page, request }) => {
    await page.goto("/he/join/check/s/62");
    await expectSeen(page.getByTestId("presence-start"), "presence start on the shared link");
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /\/og\/presence\/62\.png\?l=he$/);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", /62 מתוך 100/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    const img = await request.get("/og/presence/62.png?l=he", { maxRedirects: 0 });
    expect(img.status()).toBe(200);
    expect(img.headers()["content-type"]).toBe("image/png");
    const bad = await request.get("/og/presence/101.png", { maxRedirects: 0 });
    expect(bad.status()).toBe(302);
  });

  test("back returns to the previous question with its answer marked", async ({ page }) => {
    await page.goto("/he/join/check");
    const start = page.getByTestId("presence-start");
    await hydrated(start, "presence start button");
    await start.click();
    await page.getByTestId("presence-answer-dairy").click();
    await expect(page.getByTestId("presence-question")).toHaveAttribute("data-question", "maps");
    // Focus moves to the new question's heading, not to <body>.
    await expect(page.locator("#presence-q-title")).toBeFocused();
    await page.getByTestId("presence-back").click();
    await expect(page.getByTestId("presence-question")).toHaveAttribute("data-question", "type");
    await expect(page.getByTestId("presence-answer-dairy")).toHaveAttribute("aria-pressed", "true");
  });

  // Sapir 22/12: the phone's own Back (browser button, iPhone swipe) returns
  // a question instead of leaving the check; the in-app «חזרה» adds no entry.
  test("the phone's Back returns to the previous question, then to the intro, without leaving", async ({ page }) => {
    await page.goto("/he/join/check");
    const start = page.getByTestId("presence-start");
    await hydrated(start, "presence start button");
    await start.click();
    await page.getByTestId("presence-answer-dairy").click();
    await expect(page.getByTestId("presence-question")).toHaveAttribute("data-question", "maps");
    await page.goBack();
    await expect(page.getByTestId("presence-question")).toHaveAttribute("data-question", "type");
    await expect(page.getByTestId("presence-answer-dairy")).toHaveAttribute("aria-pressed", "true");
    // Answering again after the phone's Back moves on (it was ignored once).
    await page.getByTestId("presence-answer-dairy").click();
    await expect(page.getByTestId("presence-question")).toHaveAttribute("data-question", "maps");
    await page.goBack();
    await expect(page.getByTestId("presence-question")).toHaveAttribute("data-question", "type");
    await page.goBack();
    await expect(page.getByTestId("presence-intro")).toBeVisible();
    expect(new URL(page.url()).pathname).toMatch(/\/join\/check$/);
  });

  test("restart from the result goes back to the first question with nothing marked", async ({ page }) => {
    await page.goto("/he/join/check");
    await answerAll(page, "last");
    await page.getByTestId("presence-restart").click();
    await expect(page.getByTestId("presence-question")).toHaveAttribute("data-question", "type");
    await expect(page.locator('[data-testid^="presence-answer-"][aria-pressed="true"]')).toHaveCount(0);
  });
});
