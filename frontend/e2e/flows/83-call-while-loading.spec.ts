import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";
import { CALL_LINK_WHILE_LOADING_SCRIPT } from "../../lib/call-link-while-loading-inline";

/**
 * MEH-4300: a tap on a phone number while the page is still arriving. The
 * browser treats it as a navigation and drops the rest of the document, so the
 * visitor is left with half a page. Found by the random taps (spec 82, seed
 * «16 events»). The page here is a small one of our own whose second half is
 * held until the test lets it go: that is the race, made certain.
 */

/** A page that stops after its phone link until `finish()`. */
async function halfPage(script: string) {
  let finish = () => {};
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.write(`<!doctype html><head><script>${script}</script></head><body>
      <a id="tel" href="tel:0500000000">טלפון</a> <a id="other" href="tel:0500000001">טלפון נוסף</a>${" ".repeat(2048)}`);
    finish = () => res.end('<p id="end">סוף</p></body>');
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    finish: () => finish(),
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

/** Every navigation the page asks for, the phone app's included. */
async function askedFor(page: Page): Promise<string[]> {
  const urls: string[] = [];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.enable");
  cdp.on("Page.frameRequestedNavigation", (e) => urls.push(e.url));
  return urls;
}

test.describe("MEH-4300 a call from a page that is still arriving", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the browser name, which the product cannot move
  test.skip(({ browserName }) => browserName !== "chromium", "the drop is Chromium's, and the calls are read over CDP");

  let half: Awaited<ReturnType<typeof halfPage>>;

  test.afterEach(() => half?.close());

  const open = async (page: Page, script: string) => {
    half = await halfPage(script);
    await page.goto(half.url, { waitUntil: "commit" });
  };
  const readyState = (page: Page) => page.evaluate(() => document.readyState);
  /** The longest wait never comes, so only the end of the page can let a call go. */
  const noTimers = (page: Page) => page.addInitScript(() => { window.setTimeout = (() => 0) as never; });

  test("control: without the script the browser drops the rest of the page", async ({ page }) => {
    await open(page, "");
    await page.locator("#tel").click({ noWaitAfter: true });
    // Over, though the server has not sent the end.
    await expect.poll(() => readyState(page)).not.toBe("loading");
  });

  test("with it the page arrives whole, and then the call goes out", async ({ page }) => {
    const calls = await askedFor(page);
    await noTimers(page);
    await open(page, CALL_LINK_WHILE_LOADING_SCRIPT);
    await page.locator("#tel").click({ noWaitAfter: true });
    expect(await readyState(page), "the tap did not stop the page").toBe("loading");
    expect(calls, "the call waits for the page").toEqual([]);
    half.finish();
    await expect(page.locator("#end")).toBeVisible();
    await expect.poll(() => calls).toEqual(["tel:0500000000"]);
  });

  test("a page that never ends does not hold the call", async ({ page }) => {
    const calls = await askedFor(page);
    await open(page, CALL_LINK_WHILE_LOADING_SCRIPT);
    await page.locator("#tel").click({ noWaitAfter: true });
    await expect.poll(() => calls).toEqual(["tel:0500000000"]);
  });

  test("a handler that cancels the click still cancels the call", async ({ page }) => {
    const calls = await askedFor(page);
    await noTimers(page);
    await open(page, CALL_LINK_WHILE_LOADING_SCRIPT);
    // Like ContactCard on a desktop: the first click only shows the number.
    await page.locator("#tel").evaluate((a) => a.addEventListener("click", (e) => e.preventDefault(), { once: true }));
    await page.locator("#tel").click({ noWaitAfter: true });
    half.finish();
    await expect(page.locator("#end")).toBeVisible();
    // An ordinary call afterwards is the only one: the cancelled one never went out.
    await page.locator("#other").click({ noWaitAfter: true });
    await expect.poll(() => calls).toEqual(["tel:0500000001"]);
  });

  test("the site carries the script", async ({ request }) => {
    expect(await (await request.get("/")).text()).toContain(CALL_LINK_WHILE_LOADING_SCRIPT);
  });
});
