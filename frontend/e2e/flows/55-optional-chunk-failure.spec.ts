import type { Route } from "@playwright/test";
import { test, expect, type Page } from "./_cloudinary-stub";

/**
 * MEH-3946 — when the chat widget's code fails to download, the page stays.
 *
 * The chat is loaded by next/dynamic after hydration, from the root layout, so
 * on every page. Before, a failed download (a flaky phone network, a WebKit
 * navigation that cancels it, a deploy that replaced the build) was rethrown
 * during render, and the error boundary replaced the WHOLE page with
 * «משהו השתבש». In WebKit E2E it showed as `console.error: ChunkLoadError …
 * 3a4709iczcfuw.js from module 982666` (05-map-navigation:165 and
 * manual/producer-detail:418, 27/11). lib/optional-chunk.js now turns a
 * failed add-on download into "render nothing".
 *
 * page.route here is fault injection of the subject (the chat chunk's own
 * download), not an API mock: no backend answer is replaced (e2e/CLAUDE.md).
 *
 * The load guard stays on: its CONSOLE_ALLOW already admits the browser's
 * "Failed to load resource" line for the aborted file, so it still reds a
 * hydration error, a pageerror or a regression back to console.error.
 *
 * The chunk is found by its content (the launcher's test id), not by its
 * hashed file name, which changes with every build.
 *
 * Shown failing (PR body): with ChatWidgetLazy.jsx at its staging version the
 * first case is red: the error screen appears.
 */

const ERROR_HEADING = "משהו השתבש";
const CHAT_MARKER = '"chat-launcher"';

/**
 * page.route for every script of the page. A script still downloading when the
 * test ends would throw «Response has been disposed» into a passed test, so
 * each answer is kept here and `allChunksAnswered` waits for the open ones.
 */
const answering = new Set<Promise<void>>();
async function routeChunks(page: Page, answer: (route: Route) => Promise<void>) {
  await page.route(/\/_next\/static\/chunks\/[^/?]+\.js(?:\?|$)/, async (route) => {
    const done = answer(route);
    answering.add(done);
    try {
      await done;
    } finally {
      answering.delete(done);
    }
  });
}
async function allChunksAnswered() {
  while (answering.size) await Promise.allSettled(answering);
}

/** Aborts the JS chunk that holds the chat widget; counts the aborts. */
async function blockChatChunk(page: Page) {
  const blocked = { count: 0 };
  await routeChunks(page, async (route) => {
    const res = await route.fetch();
    const body = await res.text();
    if (body.includes(CHAT_MARKER)) {
      blocked.count += 1;
      await route.abort("failed");
      return;
    }
    await route.fulfill({ response: res, body });
  });
  return blocked;
}

test.describe("MEH-3946 a chat chunk that fails to load does not take the page down", () => {
  test.afterEach(allChunksAnswered);

  test("chat chunk blocked: the page stays, with no launcher", async ({ page }) => {
    const blocked = await blockChatChunk(page);
    await page.goto("/producers", { waitUntil: "load" });
    await expect.poll(() => blocked.count, { message: "the chat chunk must have been requested and blocked", timeout: 15_000 }).toBeGreaterThan(0);

    // Inverted wait: the error screen arrives within a frame or two of the
    // failure, so 3 s without it is the evidence.
    const crashed = await page
      .getByRole("heading", { name: new RegExp(ERROR_HEADING) })
      .waitFor({ state: "visible", timeout: 3_000 })
      .then(() => true)
      .catch(() => false);
    expect(crashed, "the error screen replaced the page after the chat chunk failed").toBe(false);
    await expect(page.locator(':is([data-testid="header-search"],[data-testid="header-search-mobile"]):visible')).toBeVisible();
    await expect(page.getByTestId("chat-launcher")).toHaveCount(0);
  });

  // 17/12: a download that fails is tried once more after a second. Measured
  // in WebKit (iPhone 13) on a local build: the chat chunk is requested twice
  // on load, and the launcher stayed away only when both failed. So the first
  // two requests are dropped here; the launcher must still come, through the
  // retry, with no give-up warning. Without the retry this case is red.
  test("the first two downloads fail: the retry brings the launcher", async ({ page }) => {
    const seen = { blocked: 0, served: 0, gaveUp: 0 };
    page.on("console", (m) => {
      if (m.text().includes("[optional-chunk] ChatWidget")) seen.gaveUp += 1;
    });
    await routeChunks(page, async (route) => {
      const res = await route.fetch();
      const body = await res.text();
      if (body.includes(CHAT_MARKER)) {
        if (seen.blocked < 2) {
          seen.blocked += 1;
          await route.abort("failed");
          return;
        }
        seen.served += 1;
      }
      await route.fulfill({ response: res, body });
    });
    await page.goto("/producers", { waitUntil: "load" });
    await expect(page.getByTestId("chat-launcher").first()).toBeAttached({ timeout: 15_000 });
    expect(seen.blocked, "both downloads on load were dropped").toBe(2);
    expect(seen.served, "the retry asked for the chunk again").toBeGreaterThan(0);
    expect(seen.gaveUp, "optionalChunk gave up before the retry").toBe(0);
  });

  test("control: nothing blocked, the launcher is there (the marker finds the chat chunk)", async ({ page }) => {
    await page.goto("/producers", { waitUntil: "load" });
    await expect(page.getByTestId("chat-launcher").first()).toBeAttached({ timeout: 15_000 });
  });
});
