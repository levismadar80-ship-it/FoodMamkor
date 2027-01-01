import { expect, type Page } from "@playwright/test";

/**
 * The phone's Back on a window that was just opened.
 *
 * An open window owns a history entry (lib/use-back-closes.js). Playwright can
 * press Back within 4 ms of the window appearing, before the browser counts that
 * entry, and then the press leaves the page (seen 3 times in 120 on a busy
 * machine, 30/12). No finger is that fast, so the test waits for the entry.
 */
export async function backOnOpenSheet(page: Page) {
  await expect
    .poll(() => page.evaluate(() => typeof window.history.state?.__mmOverlay), { message: "the open window has no history entry, so Back would leave the page" })
    .toBe("number");
  await page.goBack({ waitUntil: "commit" });
}
