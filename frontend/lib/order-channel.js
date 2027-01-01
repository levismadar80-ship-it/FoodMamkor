// @ts-check
/**
 * Module:   order-channel
 * Purpose:  MEH-4575 — remember how a buyer reached a business page (its QR,
 *           its WhatsApp, Instagram, Facebook), so the order she sends from
 *           it carries `channel` and the owner's «סיכום החודש» can count it.
 * Touches:  browser sessionStorage `meh_order_channel`: { [producerId]: channel }.
 *           Gone when the tab closes; never sent anywhere but in her order.
 * Does NOT: track anything else, or set a cookie. Does NOT guess from the
 *           referrer unless this business page is where the visit began
 *           (a visit that started elsewhere came through the site).
 * Related:  lib/use-order-cart.js (remembers on the page load),
 *           components/public/OrderSheet.jsx (reads it into the order),
 *           lib/qr.js (the printed QR already says utm_source=qr),
 *           backend/app/schemas/product_order_buy.py (`channel`, unknown dropped)
 * History:  MEH-4575 (creation, 10/12/2026; idea from ntor's ?src=wa)
 */

const KEY = "meh_order_channel";

/** `?src=` / `?utm_source=` values → the server's channels. */
const ALIASES = /** @type {Record<string, string>} */ ({
  qr: "qr",
  wa: "wa",
  whatsapp: "wa",
  ig: "ig",
  instagram: "ig",
  fb: "fb",
  facebook: "fb",
});

/** @param {string} search location.search @returns {string | null} */
export function channelFromSearch(search) {
  const params = new URLSearchParams(search);
  const raw = (params.get("src") || params.get("utm_source") || "").trim().toLowerCase();
  return ALIASES[raw] ?? null;
}

/** @param {string} referrer document.referrer @returns {string | null} */
export function channelFromReferrer(referrer) {
  let host = "";
  try {
    host = new URL(referrer).hostname.toLowerCase();
  } catch {
    // a referrer that is not a URL: no channel
    return null;
  }
  if (host === "instagram.com" || host.endsWith(".instagram.com")) return "ig";
  if (host === "facebook.com" || host.endsWith(".facebook.com") || host === "fb.com" || host === "fb.me") return "fb";
  return null;
}

/** @returns {Record<string, string>} */
function readStoredChannels() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- never rendered: the channel only rides in the order body the buyer sends, so nothing on screen moves
    const parsed = JSON.parse(sessionStorage.getItem(KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    // unreadable or garbled record: no channel known
    return {};
  }
}

/** The page the visit began on is this one (client navigation keeps the
 * first navigation entry and the first referrer). */
function landedHere() {
  try {
    const first = /** @type {PerformanceNavigationTiming | undefined} */ (performance.getEntriesByType("navigation")[0]);
    return Boolean(first) && new URL(first.name).pathname === window.location.pathname;
  } catch {
    // no navigation entry: not counted as landed here
    return false;
  }
}

/**
 * Called on a business page load. A link that says where it came from wins;
 * otherwise the referrer, only when the visit began on this page. Nothing
 * found → what was remembered before stays.
 * @param {string} producerId
 */
export function rememberChannel(producerId) {
  if (typeof window === "undefined" || !producerId) return;
  const channel =
    channelFromSearch(window.location.search) ?? (landedHere() ? channelFromReferrer(document.referrer) : null);
  if (!channel) return;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...readStoredChannels(), [producerId]: channel }));
  } catch {
    // Private mode or storage off: the order goes without a channel.
  }
}

/** @param {string} producerId @returns {string | null} */
export function orderChannel(producerId) {
  if (typeof window === "undefined" || !producerId) return null;
  return readStoredChannels()[producerId] ?? null;
}
