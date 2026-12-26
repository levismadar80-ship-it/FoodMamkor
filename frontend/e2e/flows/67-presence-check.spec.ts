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
 *           #6988 the mentions question (twelve, train 19). 23/12: the opening
 *           question; without a Google profile the photos are not asked. Later that day: the
 *           repeat-questions question and the one about customers who already bought (fourteen).
 */

const ALL = ["type", "maps", "website", "details", "ai", "products", "ordering", "hours", "faq", "updates", "photos", "reviews", "replies", "mentions"];
// The first maps answer is «many reviews», so the reviews are not asked again.
const ALL_BEST = ALL.filter((id) => id !== "reviews");
const GAP_COUNT_ALL = 13;
const STRENGTH_COUNT_ALL = 13;
const PARTS = ["found", "order", "trust"];

/** Answer every question with its first ("best") or last ("worst") option, `override` by question id. */
async function answerAll(page: Page, pick: "first" | "last", override: Record<string, string> = {}, asked: string[] = ALL) {
  const start = page.getByTestId("presence-start");
  await hydrated(start, "presence start button");
  await start.click();
  for (const [i, id] of asked.entries()) {
    const question = page.getByTestId("presence-question");
    await expect(question).toHaveAttribute("data-question", id);
    await expect(page.getByTestId("presence-progress")).toHaveAttribute("data-current", String(i + 1));
    const answers = question.locator('[data-testid^="presence-answer-"]');
    const target = override[id]
      ? question.getByTestId(`presence-answer-${override[id]}`)
      : pick === "first" ? answers.first() : answers.last();
    await target.click();
  }
  await expectSeen(page.getByTestId("presence-score"), "presence score");
}

test.describe("presence check (/join/check)", () => {
  test("weak answers: score 7, every gap with its free fill, signup CTA", async ({ page }) => {
    await page.goto("/he/join/check");
    // «unsure» on the map keeps the photos question (a «no» there skips it).
    // «no» / «never» / «none», not the last answers: «only in one place», «no
    // reviews yet» and «no Google profile» are neither a gap nor a strength.
    // «few» reviews keeps the replies question, so this is 7, not the lowest score.
    await answerAll(page, "last", { maps: "unsure", details: "no", reviews: "few", replies: "never", photos: "none" });
    await expect(page.getByTestId("presence-score-value")).toHaveText("7");
    await expect(page.getByTestId("presence-score")).toHaveAttribute("data-band", "weak");
    // The three that cost most, then the rest on request (Sapir 23/12).
    await expect(page.getByTestId("presence-gap")).toHaveCount(3);
    await page.getByTestId("presence-gaps-more").click();
    await expect(page.getByTestId("presence-gap")).toHaveCount(GAP_COUNT_ALL);
    await expect(page.getByTestId("presence-gap").first()).toHaveAttribute("data-fill", "orders");
    // «not sure» about the map is «not checked», after everything that is missing.
    await expect(page.getByTestId("presence-gap").last()).toHaveAttribute("data-fill", "maps");
    await expect(page.getByTestId("presence-gap").last()).toHaveText(/^לא נבדק: עוד לא בדקתם/);
    for (const part of PARTS) {
      await expect(page.getByTestId(`presence-verdict-${part}`)).not.toBeEmpty();
    }
    // «no time?» goes to the same request form as the /join draft card.
    await expect(page.getByTestId("presence-help-request")).toHaveAttribute("href", /\/recommend\?mine=1$/);
    await expect(page.getByTestId("presence-strengths")).toHaveCount(0);
    await expect(page.getByTestId("presence-cta")).toHaveAttribute("href", /\/register\/producer$/);
    await expect(page.getByTestId("presence-tools-link")).toHaveAttribute("href", /\/join\/tools$/);
    // Under the mouse the button stays opaque: its look's 20% green hover vanished on the green band (23/12).
    await page.getByTestId("presence-cta").hover();
    await expect.poll(() => page.getByTestId("presence-cta").evaluate((el) => {
      const probe = el.getAnimations().length ? "moving" : getComputedStyle(el).backgroundColor;
      return probe;
    })).toMatch(/^rgb\(/);
  });

  test("one gap: only WhatsApp ordering is missing", async ({ page }) => {
    await page.goto("/he/join/check");
    await answerAll(page, "first", { ordering: "whatsapp" }, ALL_BEST);
    await expect(page.getByTestId("presence-score-value")).toHaveText("92");
    await expect(page.getByTestId("presence-gap")).toHaveCount(1);
    await expect(page.getByTestId("presence-gap")).toHaveAttribute("data-fill", "orders");
    await expect(page.getByTestId("presence-strengths").locator("li")).toHaveCount(STRENGTH_COUNT_ALL - 1);
  });

  test("best answers: 100, no gaps, the no-gaps line instead of the list", async ({ page }) => {
    await page.goto("/he/join/check");
    await answerAll(page, "first", {}, ALL_BEST);
    await expect(page.getByTestId("presence-score-value")).toHaveText("100");
    await expect(page.getByTestId("presence-gap")).toHaveCount(0);
    // Nothing is missing, so the title does not say that something is left.
    await expect(page.locator("#presence-q-title")).toHaveText("הנוכחות שלכם חזקה מאוד.");
    await expectSeen(page.getByTestId("presence-no-gaps"), "no-gaps line");
    await expect(page.getByTestId("presence-cta-band").getByRole("heading", { level: 2 })).toHaveText("רוצים גם חנות אונליין במהמקור?");
    await expect(page.getByTestId("presence-result")).not.toContainText("חסר");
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

  test("no website and no Google: fewer questions, and the check continues after a reload", async ({ page }) => {
    await page.goto("/he/join/check");
    const social = page.getByTestId("presence-place-social");
    await hydrated(social, "the opening question");
    await social.click();
    await expect(social).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("presence-url")).toHaveCount(0);
    await page.getByTestId("presence-start").click();
    await page.getByTestId("presence-answer-cooking").click();
    await expect(page.getByTestId("presence-maps-open")).toHaveAttribute("target", "_blank");
    await page.getByTestId("presence-answer-no").click();
    // The website is known from the opening question, and with one place online
    // no details can differ: neither is asked.
    await expect(page.getByTestId("presence-question")).toHaveAttribute("data-question", "ai");
    await expect(page.getByTestId("presence-progress")).toContainText("מתוך 11");
    // The new question's heading takes the focus one frame after the swap. A
    // fill that starts before that types into the heading and is lost.
    await expect(page.locator("#presence-q-title")).toBeFocused();
    // ChatGPT is asked about the town she types, not the one it guesses.
    await page.getByTestId("presence-ask-ai-city").fill("צפת");
    const ask = page.getByTestId("presence-ask-ai-open");
    await expect(ask).toHaveAttribute("target", "_blank");
    await expect(ask).toHaveAttribute("href", `https://chatgpt.com/?q=${encodeURIComponent("מי מכין אוכל מוכן לשבת בצפת?")}`);
    await page.goto("/he/join/check");
    const go = page.getByTestId("presence-resume-go");
    await hydrated(go, "the continue button");
    await go.click();
    await expect(page.getByTestId("presence-question")).toHaveAttribute("data-question", "ai");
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

  // 23/12: the opening screen is longer than a phone, so its start button is
  // tapped scrolled down; the first question was left above the screen.
  test("on a phone the question is in view after the start and after «חזרה»", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 560 });
    await page.goto("/he/join/check");
    const social = page.getByTestId("presence-place-social");
    await hydrated(social, "the opening question");
    await social.click();
    await page.getByTestId("presence-start").click();
    const title = page.locator("#presence-q-title");
    const question = page.getByTestId("presence-question");
    await expect(question).toHaveAttribute("data-question", "type");
    await expect(title).toBeInViewport();
    // The last answer is below this short screen, so the question is left
    // scrolled down; «חזרה» uses the browser's history, which would bring
    // that scroll back.
    await page.getByTestId("presence-answer-other").click();
    await expect(question).toHaveAttribute("data-question", "maps");
    await page.getByTestId("presence-back").click();
    await expect(question).toHaveAttribute("data-question", "type");
    // The browser restores a scroll position after the question is drawn.
    const scrolled = await page.evaluate(async () => {
      for (let i = 0; i < 10; i++) await new Promise(requestAnimationFrame);
      return window.scrollY;
    });
    expect(scrolled).toBe(0);
    await expect(title).toBeInViewport();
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
    // «not on Google» and «hardly any reviews» also drop the photos and the replies.
    await answerAll(page, "last", {}, ALL.filter((id) => id !== "photos" && id !== "replies"));
    await page.getByTestId("presence-restart").click();
    await expect(page.getByTestId("presence-question")).toHaveAttribute("data-question", "type");
    await expect(page.locator('[data-testid^="presence-answer-"][aria-pressed="true"]')).toHaveCount(0);
  });
});
