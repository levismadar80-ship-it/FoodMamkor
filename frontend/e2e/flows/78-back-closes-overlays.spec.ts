/**
 * Module:   78-back-closes-overlays
 * Purpose:  The phone's own Back closes an open sheet and stays on the page
 *           (Sapir 22/12: «החזרה הרגילה לא עובדת»). lib/use-back-closes.js
 *           gives an open overlay one history entry on the same address.
 * Does NOT: test each overlay: the unit test (__tests__/UseBackCloses.test.jsx)
 *           holds the stack, the dead entries and the nesting; this spec holds
 *           the hook inside the real Next router, on the two sheets every page
 *           has on a phone (the site search, the account sheet), and that a
 *           filter picked in the open filter sheet survives the Back.
 * History:  MEH-2857 follow-up (22/12/2026).
 */
import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";
import { backOnOpenSheet } from "./_sheet-back";

// Hebrew is the default locale and has no prefix in the address.
const START = "/";
const PAGE = "/events";
const path = (url: string) => new URL(url).pathname;

test.beforeEach(async ({ page }, testInfo) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project, which the product cannot move: the phone sheets exist on the mobile project only
  test.skip(testInfo.project.name !== "mobile", "phone Back on phone sheets; one project is enough");
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto(START);
  await page.goto(PAGE);
});

test("the search sheet: Back closes it and stays on the page, a second Back leaves", async ({ page }) => {
  const open = page.getByTestId("header-search-mobile").filter({ visible: true });
  await hydrated(open, "header search button");
  await expect(open).toBeInViewport();
  await open.click();
  await expect(page.getByTestId("header-search-sheet")).toBeVisible();
  await backOnOpenSheet(page);
  await expect(page.getByTestId("header-search-sheet")).toBeHidden();
  expect(path(page.url())).toBe(PAGE);
  await page.goBack();
  await expect.poll(() => path(page.url())).toBe(START);
});

test("the account sheet closed with its ×: one Back leaves the page", async ({ page }) => {
  const account = page.getByTestId("bottom-nav").getByRole("button", { expanded: false }).last();
  await hydrated(account, "bottom nav account button");
  await expect(account).toBeInViewport();
  await account.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  const close = page.getByTestId("account-sheet-close");
  await expect(close).toBeInViewport();
  await close.click();
  await expect(sheet).toBeHidden();
  await page.goBack();
  await expect.poll(() => path(page.url())).toBe(START);
});

test("a link inside the account sheet still opens its page, and Back returns once", async ({ page }) => {
  const account = page.getByTestId("bottom-nav").getByRole("button", { expanded: false }).last();
  await hydrated(account, "bottom nav account button");
  await expect(account).toBeInViewport();
  await account.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await sheet.locator('a[href*="/login"]').first().click();
  await expect.poll(() => path(page.url())).toMatch(/\/login$/);
  await page.goBack();
  await expect.poll(() => path(page.url())).toBe(PAGE);
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.goBack();
  await expect.poll(() => path(page.url())).toBe(START);
});

// Review of PR 7207: a filter is written on the sheet's own history entry, so
// Back returned to the address without it and the list lost the filter.
test("a filter picked in the filter sheet: Back closes the sheet and keeps the filter", async ({ page }) => {
  await page.goto("/producers");
  const open = page.getByTestId("header-discovery-filters").filter({ visible: true });
  await hydrated(open, "filter button");
  await expect(open).toBeInViewport();
  await open.click();
  const sheet = page.locator("#filter-sheet-panel").filter({ visible: true });
  await expect(sheet).toBeVisible();
  const chip = sheet.getByRole("switch", { checked: false }).first();
  await expect(chip).toBeInViewport();
  await chip.click();
  await expect.poll(() => new URL(page.url()).search).not.toBe("");
  const filtered = new URL(page.url()).search;
  await page.goBack();
  await expect(sheet).toBeHidden();
  expect(path(page.url())).toBe("/producers");
  expect(new URL(page.url()).search).toBe(filtered);
  await page.goBack();
  await expect.poll(() => path(page.url())).toBe(PAGE);
});
