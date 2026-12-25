import { test, expect, type Page } from "./_cloudinary-stub";
import { routeChunks } from "./_chunk-route";
import { assistantEntry, openAndCloseAssistant } from "./_assistant";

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
const JS_CHUNKS = /\/_next\/static\/chunks\/[^/?]+\.js(?:\?|$)/;

/** Aborts the JS chunk that holds the chat widget; counts the aborts. */
async function blockChatChunk(page: Page) {
  const blocked = { count: 0 };
  const { settle } = await routeChunks(page, JS_CHUNKS, async (route, body) => {
    if (!body.includes(CHAT_MARKER)) return;
    blocked.count += 1;
    await route.abort("failed");
    return "handled";
  });
  return { blocked, settle };
}

test.describe("MEH-3946 a chat chunk that fails to load does not take the page down", () => {
  test("chat chunk blocked: the page stays, with no launcher and no panel", async ({ page }) => {
    const { blocked, settle } = await blockChatChunk(page);
    await page.goto("/producers", { waitUntil: "load" });
    // A phone asks for the chat only when the assistant is pressed (MEH-4821).
    await assistantEntry(page).or(page.getByTestId("header-search")).first().waitFor();
    if (await page.getByTestId("header-assistant").isVisible()) await assistantEntry(page).click();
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
    await settle();
  });

  // 17/12: a download that fails is tried once more after a second. Measured
  // in WebKit (iPhone 13) on a local build: the chat chunk is requested twice
  // on load, and the launcher stayed away only when both failed. So every
  // request of the first half second is dropped here (one or two of them); the
  // assistant must still come, through the retry, with no give-up warning.
  // Without the retry this case is red.
  test("the first downloads fail: the retry brings the assistant", async ({ page }) => {
    const seen = { blocked: 0, served: 0, gaveUp: 0, firstAt: 0 };
    page.on("console", (m) => {
      if (m.text().includes("[optional-chunk] ChatWidget")) seen.gaveUp += 1;
    });
    const { settle } = await routeChunks(page, JS_CHUNKS, async (route, body) => {
      if (!body.includes(CHAT_MARKER)) return;
      seen.firstAt ||= Date.now();
      if (Date.now() - seen.firstAt < 500) {
        seen.blocked += 1;
        await route.abort("failed");
        return "handled";
      }
      seen.served += 1;
    });
    await page.goto("/producers", { waitUntil: "load" });
    await openAndCloseAssistant(page);
    expect(seen.blocked, "the first downloads were dropped").toBeGreaterThan(0);
    expect(seen.served, "the retry asked for the chunk again").toBeGreaterThan(0);
    expect(seen.gaveUp, "optionalChunk gave up before the retry").toBe(0);
    await settle();
  });

  test("control: nothing blocked, the assistant opens (the marker finds the chat chunk)", async ({ page }) => {
    await page.goto("/producers", { waitUntil: "load" });
    await openAndCloseAssistant(page);
    await expect(assistantEntry(page), "the way in stays after closing").toBeVisible();
  });
});

/**
 * MEH-4467, 24/12 — the header fetches the search sheet's code once the browser
 * is idle. With the network lost at that moment the bare import() was an uncaught
 * ChunkLoadError, which also made 69-send-once-and-offline pass only on a retry
 * (#7613's run). The idle callback is held until the network is gone, so the
 * order is fixed and not a race. Red with the bare import() in Header.jsx.
 */
test("the search sheet's idle download meets a lost network: no page error, and a later tap opens it", async ({ page, context }) => {
  const errors: string[] = [];
  const gaveUp: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e).split("\n")[0]));
  page.on("console", (m) => {
    if (m.text().includes("[optional-chunk] HeaderSearchSheet preload")) gaveUp.push(m.text());
  });
  await page.addInitScript(() => {
    const now = { didTimeout: true, timeRemaining: () => 0 };
    const held: IdleRequestCallback[] = [];
    let released = false; // a callback asked for after the release runs at once
    window.requestIdleCallback = (cb) => (released ? window.setTimeout(() => cb(now), 0) : held.push(cb));
    window.cancelIdleCallback = () => {};
    (window as unknown as { runIdle: () => void }).runIdle = () => {
      released = true;
      held.splice(0).forEach((cb) => cb(now));
    };
  });
  await page.goto("/about", { waitUntil: "load" });
  const search = page.locator(':is([data-testid="header-search"],[data-testid="header-search-mobile"]):visible');
  await expect(search).toBeVisible();
  await context.setOffline(true);
  await page.evaluate(() => (window as unknown as { runIdle: () => void }).runIdle());
  await expect.poll(() => gaveUp.length + errors.length, { message: "control: the idle download never failed", timeout: 15_000 }).toBeGreaterThan(0);
  expect(errors, "the idle download failed as an uncaught error").toEqual([]);
  await context.setOffline(false);
  await expect(search).toBeInViewport();
  await search.click();
  await expect(page.getByRole("dialog"), "the search sheet opens once the network is back").toBeVisible({ timeout: 15_000 });
});
