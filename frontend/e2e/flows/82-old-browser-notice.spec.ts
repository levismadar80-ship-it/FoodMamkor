/**
 * Spec:     82-old-browser-notice
 * Purpose:  A phone whose browser cannot read our JavaScript is told so at the
 *           top of the page (iPhone on iOS 15.4, checked 23/12/2026: the
 *           buttons were dead and nothing said why). A browser that can read it
 *           never sees the notice.
 * How:      Chromium reads everything, so the old browser is made here: the
 *           document's newest syntax is broken and the bundles do not load,
 *           which is what a browser with no grammar for them ends up with.
 * Does NOT: re-test the two gate scripts (__tests__/OldBrowserNotice.test.jsx).
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./_cloudinary-stub";

// The aborted bundles are the point of the spec, and each logs a console error.
test.use({ loadGuard: "off" });

/** How lib/old-browser-gate-inline.js opens its second script. */
const NEW_SYNTAX = "(class{static{";

const notice = (page: Page) => page.locator("[data-old-browser-notice]");

async function becomeOldBrowser(page: Page) {
  await page.route("**/*", async (route) => {
    const type = route.request().resourceType();
    if (type === "script") return route.abort();
    if (type !== "document") return route.fallback();
    const response = await route.fetch();
    const html = await response.text();
    expect(html).toContain(NEW_SYNTAX);
    const body = html.replaceAll(NEW_SYNTAX, "(class{@@{");
    return route.fulfill({ response, body });
  });
}

for (const path of ["/", "/register/producer"]) {
  test(`an old browser is told the site does not work on it: ${path}`, async ({ page }) => {
    await becomeOldBrowser(page);
    await page.goto(path);
    await expect(notice(page)).toBeInViewport();
    // Its buttons do nothing there, so it must not cover the page.
    await expect(page.locator(".cookie-banner")).toBeHidden();
  });
}

test("a browser that reads our JavaScript sees no notice", async ({ page }) => {
  await page.goto("/");
  await expect(notice(page)).toBeAttached();
  await expect(notice(page)).toBeHidden();
});
