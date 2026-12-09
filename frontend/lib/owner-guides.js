// @ts-check
/**
 * Module:   owner-guides
 * Purpose:  The business guides: one list for the public index
 *           (/about/for-businesses/guides) and the «מדריכים» group in the
 *           dashboard's tools tab, so a guide added here shows in both.
 * Does NOT: hold copy. Titles live in `guides.<nsKey>.title`; the short
 *           dashboard labels in `dashboard.producer.guides.rows.<nsKey>`.
 * History:  29/11/2026 (Sapir chose placement A: next to the action + a
 *           guides group in «כלים»). Refs MEH-3429.
 */
import { ORDERS_GUIDE_PATH } from "@/lib/orders-guide";
import { GROUP_BUYS_GUIDE_PATH, RESCUE_GUIDE_PATH, rescueGuideLive } from "@/lib/tool-guides";

const GUIDES_INDEX_PATH = "/about/for-businesses/guides";

/**
 * The guides with a page under GUIDES_INDEX_PATH, in index order.
 * `cardKey` (under `guides`) is the index card's text: its own card_previews
 * entry, or the page preview when the two would say the same thing (MEH-4039,
 * messages-hygiene: one string, one key).
 */
export const BUSINESS_GUIDES = Object.freeze([
  { slug: "business-story", nsKey: "business_story", readMinutes: 4, cardKey: "index.card_previews.business_story" },
  { slug: "product-photography", nsKey: "product_photography", readMinutes: 3, cardKey: "product_photography.preview" },
  { slug: "customer-messages", nsKey: "customer_messages", readMinutes: 6, cardKey: "index.card_previews.customer_messages" },
  { slug: "asking-for-reviews", nsKey: "asking_for_reviews", readMinutes: 3, cardKey: "index.card_previews.asking_for_reviews" },
  // 1/12/2026 (Refs MEH-3429): three topics the big sellers' handbooks cover
  // and ours did not (Etsy: pricing, seasonal; Wolt / Airbnb: getting found).
  { slug: "product-pricing", nsKey: "product_pricing", readMinutes: 3, cardKey: "product_pricing.preview" },
  { slug: "getting-found", nsKey: "getting_found", readMinutes: 3, cardKey: "getting_found.preview" },
  { slug: "seasonal-calendar", nsKey: "seasonal_calendar", readMinutes: 3, cardKey: "seasonal_calendar.preview" },
  // MEH-4203: pickup points, delivery zones and handover day (delivery days stage 3e).
  { slug: "delivery-days", nsKey: "delivery_days", readMinutes: 5, cardKey: "delivery_days.preview" },
  // MEH-4405: the free WhatsApp Business greeting, away message and quick replies.
  { slug: "whatsapp-replies", nsKey: "whatsapp_replies", readMinutes: 3, cardKey: "whatsapp_replies.preview" },
  // 8/12/2026 (Refs MEH-4423, owner cold read): hosts with no products, and
  // how customers pay the business directly (Wolt / Etsy seller help covers both).
  { slug: "events-workshops", nsKey: "events_workshops", readMinutes: 3, cardKey: "events_workshops.preview" },
  { slug: "getting-paid", nsKey: "getting_paid", readMinutes: 2, cardKey: "getting_paid.preview" },
]);

/** @param {string} slug */
export const guidePath = (slug) => `${GUIDES_INDEX_PATH}/${slug}`;

export const PHOTO_GUIDE_PATH = guidePath("product-photography");
export const REVIEWS_GUIDE_PATH = guidePath("asking-for-reviews");

/**
 * The rows of the dashboard «מדריכים» group, in the order an owner meets the
 * tasks: photos, story, orders, pickup points and delivery days (MEH-4203),
 * getting paid (MEH-4423), workshops and events (MEH-4423), messages, WhatsApp ready-made replies (MEH-4405), reviews, then pricing, getting
 * found and the holiday calendar (1/12/2026; not for organizers). The orders guide is a
 * /join page, not an article, and organizers take no orders.
 * @param {{ isOrganizer?: boolean }} [opts]
 */
export function dashboardGuideRows({ isOrganizer = false } = {}) {
  const byKey = Object.fromEntries(BUSINESS_GUIDES.map((g) => [g.nsKey, g]));
  const article = (/** @type {string} */ k) => ({
    key: k,
    href: guidePath(byKey[k].slug),
    readMinutes: byKey[k].readMinutes,
  });
  return [
    article("product_photography"),
    article("business_story"),
    ...(isOrganizer
      ? []
      : [
          { key: "orders", href: ORDERS_GUIDE_PATH, readMinutes: 3 },
          // MEH-4203: right after the orders guide it builds on; organizers take no orders.
          article("delivery_days"),
          // MEH-4316: the two other /join explainer pages, after the orders pair.
          ...(rescueGuideLive() ? [{ key: "rescue", href: RESCUE_GUIDE_PATH, readMinutes: 2 }] : []),
          { key: "group_buys", href: GROUP_BUYS_GUIDE_PATH, readMinutes: 2 },
          // MEH-4423: after the tools that take money; organizers take none.
          article("getting_paid"),
        ]),
    // MEH-4423: workshops and events are open to every business, organizers included.
    article("events_workshops"),
    article("customer_messages"),
    // MEH-4405: setting up what the messages guide teaches; organizers answer on WhatsApp too.
    article("whatsapp_replies"),
    article("asking_for_reviews"),
    // An organizer sells no products and has neither the «שיתוף» / Google
    // tiles nor the holiday reminder these three point to (1/12/2026).
    ...(isOrganizer ? [] : [article("product_pricing"), article("getting_found"), article("seasonal_calendar")]),
  ];
}
