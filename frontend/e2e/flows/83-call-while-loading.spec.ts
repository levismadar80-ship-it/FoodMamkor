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
      <a id="tel" href="tel:0500000000">טלפון</a>${" ".repeat(2048)}`);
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
  test("control: without the script the browser drops the rest of the page", async ({ page }) => {
    const half = await halfPage("");
    await page.goto(half.url, { waitUntil: "commit" });
    await page.locator("#tel").click({ noWaitAfter: true });
    await expect.poll(() => page.evaluate(() => document.readyState)).not.toBe("loading");
    half.finish();
    await expect(page.locator("#end")).toHaveCount(0);
    half.close();
  });

  test("with it the page arrives whole, and then the call goes out", async ({ page }) => {
    const calls = await askedFor(page);
    const half = await halfPage(CALL_LINK_WHILE_LOADING_SCRIPT);
    await page.goto(half.url, { waitUntil: "commit" });
    await page.locator("#tel").click({ noWaitAfter: true });
    expect(await page.evaluate(() => document.readyState), "the tap did not stop the page").toBe("loading");
    expect(calls, "the call waits for the page").toEqual([]);
    half.finish();
    await expect(page.locator("#end")).toBeVisible();
    await expect.poll(() => calls).toEqual(["tel:0500000000"]);
    half.close();
  });

  test("a page that never ends does not hold the call", async ({ page }) => {
    const calls = await askedFor(page);
    const half = await halfPage(CALL_LINK_WHILE_LOADING_SCRIPT);
    await page.goto(half.url, { waitUntil: "commit" });
    await page.locator("#tel").click({ noWaitAfter: true });
    await expect.poll(() => calls).toEqual(["tel:0500000000"]);
    half.close();
  });

  test("the site carries the script", async ({ request }) => {
    expect(await (await request.get("/")).text()).toContain(CALL_LINK_WHILE_LOADING_SCRIPT);
  });
});
