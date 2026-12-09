import { expect, test } from "./_cloudinary-stub";
import type { Page } from "@playwright/test";
import { expectSeen } from "./_seen";
import { hydrated } from "./_hydrated";

/**
 * Module:   67-presence-check
 * Purpose:  The free presence check on /join/check (MEH-4407) from the intro
 *           to the result, for the three gap counts of the 5-state rule:
 *           many gaps (worst answers), one gap, none (best answers), and the
 *           back button between questions.
 * Does NOT: re-check the score arithmetic (__tests__/presence-check.test.js
 *           does) or call any API: the quiz runs in the browser.
 * Related:  components/join/PresenceCheck.jsx · components/join/PresenceResult.jsx.
 * History:  MEH-4407 (creation).
 */

const QUESTION_COUNT = 8;
const GAP_COUNT_ALL = 7;
const STRENGTH_COUNT_ALL = 7;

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
    await answerAll(page, "last");
    await expect(page.getByTestId("presence-score-value")).toHaveText("0");
    await expect(page.getByTestId("presence-score")).toHaveAttribute("data-band", "weak");
    await expect(page.getByTestId("presence-gap")).toHaveCount(GAP_COUNT_ALL);
    await expect(page.getByTestId("presence-gap").first()).toHaveAttribute("data-fill", "reviews");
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

  test("restart from the result goes back to the first question with nothing marked", async ({ page }) => {
    await page.goto("/he/join/check");
    await answerAll(page, "last");
    await page.getByTestId("presence-restart").click();
    await expect(page.getByTestId("presence-question")).toHaveAttribute("data-question", "type");
    await expect(page.locator('[data-testid^="presence-answer-"][aria-pressed="true"]')).toHaveCount(0);
  });
});
