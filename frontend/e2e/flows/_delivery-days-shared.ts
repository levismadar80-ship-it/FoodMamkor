/**
 * Module:   _delivery-days-shared
 * Purpose:  What the four delivery-days role specs (60-delivery-days-*.spec.ts,
 *           MEH-4186) share: the seeded businesses and their places, the
 *           gate on the PR run's local backend, opening the order sheet, and
 *           an owner's browser context.
 * Touches:  /api/auth/login (one login per owner per run).
 * Does NOT: seed anything — backend/scripts/seed_delivery_days_demo.py does,
 *           on the PR run's local DB only (staging has no such business).
 * Related:  flows/57-order-journey.spec.ts (ownerContext / mobileOf, the same
 *           shape) · backend/scripts/seed_delivery_days_demo.py (POINTS, ZONES).
 * History:  MEH-4186 (creation).
 */
import fs from "node:fs";
import { request, type Browser, type BrowserContext } from "@playwright/test";
import { test, expect, type Page } from "./_cloudinary-stub";
import { fixturePath } from "../auth-fixture";
import { loginFailureMessage, withRateLimitRetry } from "../login-retry";

const API = process.env.E2E_API_URL || "";
export const LOCAL_BACKEND = /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(API);
export const NO_LOCAL_BACKEND = "needs the PR run's local backend (E2E_API_URL); staging has no delivery-days business";

// The seed (backend/scripts/seed_delivery_days_demo.py). Each place has hours
// no other place shares, so a time on screen tells which place offered it.
export const MANY = { slug: "delivery-days-demo", owner: "days-owner@example.com" };
export const ONE = { slug: "delivery-one-point-demo", owner: "one-point-owner@example.com" };
export const NONE = { slug: "order-journey-demo", owner: "order-owner@example.com" };
export const POINT_A = { label: "מרכז קהילתי נווה שאנן", street: "תרצה 10", first: "08:00" };
export const POINT_B = { label: "צרכניית כרמל", street: "חורב 5", first: "16:00" };
export const ONE_POINT = { label: "גינת המושבה", first: "09:00" };
export const ZONE_CARMEL = { name: "הכרמל", city: "חיפה", first: "12:00" }; // the shared delivery hours
export const ZONE_KRAYOT = { name: "הקריות", city: "קריית ביאליק", first: "20:00" };
export const NONE_FIRST = "08:00"; // order-journey-demo: pickup 08:00-20:00

/** Pick the first product on the business page and open the order sheet. */
export async function openSheet(page: Page, slug: string) {
  // The cookie banner sits over the order bar on desktop; a returning visitor has answered it.
  await page.addInitScript(() => window.localStorage.setItem("cookieConsent", "essential"));
  await page.goto(`/${slug}`);
  const add = page.getByTestId("order-add").first();
  await expect(add).toBeVisible({ timeout: 20_000 });
  await add.click();
  await page.getByTestId("order-bar-open").click();
  const sheet = page.getByTestId("order-sheet");
  await expect(sheet).toBeVisible();
  return sheet;
}

/**
 * The Israel calendar day `n` days from today, as the day row's values
 * ("YYYY-MM-DD"). Calendar arithmetic on today's Israel date, not "now + n
 * × 24 h", which lands on the wrong day the night the clocks change.
 */
export function israelDayPlus(n: number): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
  const [y, m, d] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Pick one calendar day in the order sheet's day row. */
export async function pickDay(sheet: ReturnType<Page["getByTestId"]>, day: string) {
  const pill = sheet.getByTestId("order-sheet-day").locator(`[data-value="${day}"]`);
  await expect(pill).toBeVisible({ timeout: 15_000 });
  await pill.click();
}

/**
 * Pick tomorrow in the day row, then read its times. Today's first hours are
 * gone once the clock passes them (08:00 is not offered at 07:30 IL), so a
 * check on a place's first hour reads a whole day. Every seeded place is open
 * every day of the week, so tomorrow always has the row and all its hours.
 */
export async function tomorrowSlotTexts(sheet: ReturnType<Page["getByTestId"]>): Promise<string[]> {
  await pickDay(sheet, israelDayPlus(1));
  return slotTexts(sheet);
}

/** The text of every time offered on the day shown (the first day by default). */
export async function slotTexts(sheet: ReturnType<Page["getByTestId"]>): Promise<string[]> {
  const slots = sheet.getByTestId("order-sheet-slot").getByRole("radio");
  await expect(slots.first()).toBeVisible({ timeout: 15_000 });
  return slots.allInnerTexts();
}

/** The running project's device settings, for a context built by hand. */
function deviceOf(info: ReturnType<typeof test.info>) {
  const { baseURL, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, locale, timezoneId, reducedMotion, ignoreHTTPSErrors } =
    info.project.use;
  return { baseURL, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, locale, timezoneId, reducedMotion, ignoreHTTPSErrors };
}

/** A browser context logged in as a seeded owner (one /auth/login). */
export async function ownerContext(browser: Browser, origin: string, email: string): Promise<BrowserContext> {
  const password = process.env.DEMO_OWNER_PASSWORD || "";
  expect(password, "DEMO_OWNER_PASSWORD must be set for the delivery-days owners").not.toBe("");
  const ctx = await request.newContext({ baseURL: origin });
  try {
    const { response, attempts } = await withRateLimitRetry(() =>
      ctx.post("/api/auth/login", { data: { email, password } }),
    );
    if (!response.ok()) throw new Error(loginFailureMessage("delivery-days owner", email, origin, response.status(), attempts));
    const { access_token: token } = await response.json();
    const state = await ctx.storageState();
    const bypass = JSON.parse(fs.readFileSync(fixturePath("bypass"), "utf8"));
    state.cookies = [...state.cookies, ...(bypass.cookies ?? [])];
    state.origins = [{ origin, localStorage: [{ name: "token", value: token }, { name: "cookieConsent", value: "essential" }] }];
    return browser.newContext({ storageState: state, ...deviceOf(test.info()), baseURL: origin });
  } finally {
    await ctx.dispose();
  }
}

/** The owner's bearer token from a context ownerContext built. */
export async function tokenOf(context: BrowserContext): Promise<string> {
  const state = await context.storageState();
  const entry = state.origins[0]?.localStorage.find((item) => item.name === "token");
  return entry?.value ?? "";
}
