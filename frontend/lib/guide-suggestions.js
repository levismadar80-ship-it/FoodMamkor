// @ts-check
/**
 * Module:   guide-suggestions
 * Purpose:  Which three guides the owner's search offers before she types:
 *           the guide of the tool she is on, then what her shop still lacks,
 *           then guides for what she sells. A guide opened in this browser
 *           is not offered again (rememberGuide / readGuides).
 * Touches:  localStorage `mehamakor.guides_read`: the addresses of the opened
 *           guides, nothing about who.
 * Does NOT: ask the server (the caller passes GET /producers/me), hold copy, or
 *           ask the AI. A shop that filled a gap stops getting its guide.
 * Related:  lib/owner-guides.js (the list), components/producer/DashboardSearch.jsx,
 *           components/RememberGuide.jsx (on every guide page).
 * History:  26/12/2026 (creation; Sapir asked for guides that fit the business). Refs MEH-4467.
 */
import { dashboardGuideRows } from "@/lib/owner-guides";
import { isDefaultDescription } from "@/lib/producer-completeness";

export const SUGGESTED_GUIDES = 3;
export const GUIDES_READ_KEY = "mehamakor.guides_read";

/** Addresses of the guides opened in this browser. @returns {string[]} */
export function readGuides() {
  try {
    const kept = JSON.parse(localStorage.getItem(GUIDES_READ_KEY) || "[]");
    return Array.isArray(kept) ? kept : [];
  } catch {
    // unreadable or garbled list: no guide counted as read
    return [];
  }
}

/** @param {string} href without the locale; anything but a live guide is ignored */
export function rememberGuide(href) {
  const read = readGuides();
  if (read.includes(href) || !dashboardGuideRows().some((row) => row.href === href)) return;
  try {
    localStorage.setItem(GUIDES_READ_KEY, JSON.stringify([...read, href]));
  } catch {
    // Storage full: the guide may be offered once more.
  }
}
// The gallery guide asks for a few angles; reviews show an average from three.
const ENOUGH = 3;

/** The guide of a tool, on that tool's own screens. @type {ReadonlyArray<[string, string]>} */
const BY_PAGE = [
  ["/producer/dashboard/group-buys", "group_buys"],
  ["/producer/dashboard/rescue", "rescue"],
  ["/producer/dashboard/events", "events_workshops"],
  ["/producer/dashboard/experiences", "events_workshops"],
  ["/producer/dashboard/reviews", "asking_for_reviews"],
  ["/producer/dashboard/google-profile", "getting_found"],
  ["/producer/dashboard/insights", "getting_found"],
];

/** @param {unknown} list */
const howMany = (list) => (Array.isArray(list) ? list.length : 0);

/** What the shop lacks, most useful first. @param {any} shop */
function gaps(shop) {
  const sells = howMany(shop.products) > 0;
  const hosts = (shop.owner_experiences_count ?? 0) > 0 || (shop.upcoming_events_count ?? 0) > 0;
  const story = (shop.description || "").trim();
  return [
    howMany(shop.images) < ENOUGH && "product_photography",
    (!story || isDefaultDescription(story)) && "business_story",
    !sells && !hosts && "events_workshops",
    sells && !shop.takes_site_orders && "orders",
    sells && !shop.payment_info && "getting_paid",
    shop.status === "approved" && (shop.reviews_count ?? 0) < ENOUGH && "asking_for_reviews",
  ];
}

/**
 * @param {any} shop GET /producers/me, or undefined when it could not be read
 * @param {string} pathname without the locale
 * @param {string[]} [read] addresses of guides she already opened
 * @returns {{ key: string, href: string }[]} at most SUGGESTED_GUIDES, only live guides she has not opened; may be empty
 */
export function suggestedGuides(shop, pathname, read = []) {
  const live = new Map(dashboardGuideRows().filter((row) => !read.includes(row.href)).map((row) => [row.key, row]));
  const page = BY_PAGE.find(([path]) => pathname === path || pathname.startsWith(`${path}/`))?.[1];
  // Pricing a product and preparing for a holiday are for whoever has products.
  const forAll = ["getting_found", "customer_messages", "whatsapp_replies"];
  const general = shop && howMany(shop.products) > 0 ? ["product_pricing", "seasonal_calendar", ...forAll] : forAll;
  const keys = new Set([page, ...(shop ? gaps(shop) : []), ...general]);
  return [...keys].flatMap((key) => (key && live.get(key)) || []).slice(0, SUGGESTED_GUIDES);
}
