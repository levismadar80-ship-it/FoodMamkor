// @ts-check
/**
 * Module:   buyer-locale
 * Purpose:  Tells the server which site a customer orders from, or signs up
 *           from, so the emails about it come in the language she read.
 * Does NOT: put it in the order's body: the server refuses a field it does not
 *           know, and on a release this page can be live minutes before the new
 *           server. A server that does not know `?locale=` ignores it.
 *           Does NOT send anything on the Hebrew site: Hebrew is the default.
 * Related:  lib/order-sheet.js sendOrder, lib/custom-request.js
 *           sendCustomRequest, backend/app/routers/product_order_buyer.py
 *           The account's requests and the sign-ups get it in lib/api.js, from the
 *           page's address.
 * History:  MEH-4467 (creation)
 */
import { routing } from "@/i18n/routing";

/**
 * The request options of an order: `?locale=en` on the English site, none on
 * the Hebrew one. A language added to i18n/routing.js is sent with no change.
 * @param {string} [locale] the page's language
 */
export function buyerLocaleOptions(locale) {
  return locale && locale !== routing.defaultLocale ? { params: { locale } } : {};
}

/**
 * The language of the page she is on, read from the address: for code that runs
 * where there is no useLocale. A page with no language in its address is Hebrew.
 * @returns {string}
 */
export function pageLocale() {
  const first = window.location.pathname.split("/")[1];
  return routing.locales.find((locale) => locale === first) ?? routing.defaultLocale;
}

/** Requests whose answer reaches the person by email (backend/app/services/auth_emails.py). */
const ACCOUNT_EMAIL_PATHS = new Set([
  "/auth/register",
  "/auth/google",
  "/auth/apple",
  "/auth/forgot-password",
  "/auth/reset-password",
  "/auth/resend-verify",
  "/auth/me/delete",
  "/users/me",
  "/users/me/password",
]);

/**
 * The same, for what a visitor leaves with no account: a sign-up for an event or
 * a workshop, and «tell me when they deliver to my town».
 */
const VISITOR_EMAIL_PATHS = [
  /^\/(events|experiences)\/[^/]+\/registrations$/,
  /^\/producers\/[^/]+\/delivery-waitlist$/,
];

/**
 * Adds the page's language to a request that is answered by an email.
 * One place for all of them, because a button for the same request stands on
 * several screens.
 * @param {{ url?: string, method?: string, params?: any }} config
 */
export function addEmailLocale(config) {
  if (typeof window === "undefined" || (config.method ?? "get").toLowerCase() === "get") return;
  const url = config.url ?? "";
  if (!ACCOUNT_EMAIL_PATHS.has(url) && !VISITOR_EMAIL_PATHS.some((path) => path.test(url))) return;
  const { params } = buyerLocaleOptions(pageLocale());
  if (params) config.params = { ...config.params, ...params };
}
