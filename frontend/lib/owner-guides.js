// @ts-check
/**
 * Module:   owner-guides
 * Purpose:  The business guides: one list for the public index
 *           (/about/for-businesses/guides) and the «מדריכים» group in the
 *           dashboard's tools tab, so a guide added here shows in both.
 * Writing:  every guide keeps one shape (why, numbered steps, closed «details»):
 *           docs/guides/WRITING_GUIDES.md, held by OwnerGuideShapeGuard.test.jsx.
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
  { slug: "business-story", nsKey: "business_story", readMinutes: 2, cardKey: "index.card_previews.business_story" },
  { slug: "product-photography", nsKey: "product_photography", readMinutes: 2, cardKey: "product_photography.preview" },
  { slug: "customer-messages", nsKey: "customer_messages", readMinutes: 2, cardKey: "customer_messages.preview" },
  { slug: "asking-for-reviews", nsKey: "asking_for_reviews", readMinutes: 2, cardKey: "index.card_previews.asking_for_reviews" },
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
  // 8/12/2026 (Sapir approved the text): the free checks a local-marketing
  // audit runs (Google, same details everywhere, reviews, AI answers, links).
  { slug: "self-check", nsKey: "self_check", readMinutes: 3, cardKey: "self_check.preview" },
]);

/**
 * The four groups of guides, in order, shared by the public index and the
 * dashboard card (Sapir 8/12/2026: «לסדר ולמיין»; Etsy's Seller Handbook and
 * Shopify Help group by topic too). A key is an article's `nsKey` or one of
 * the dashboard-only /join explainers (orders, rescue, group_buys). Headings:
 * `dashboard.producer.guides.groups.<key>` (one key, read by both pages).
 */
export const GUIDE_GROUPS = Object.freeze([
  { key: "your_page", items: ["business_story", "product_photography", "product_pricing"] },
  { key: "new_customers", items: ["getting_found", "self_check", "asking_for_reviews", "seasonal_calendar"] },
  {
    key: "orders_payment",
    items: ["orders", "customer_messages", "whatsapp_replies", "delivery_days", "getting_paid"],
  },
  { key: "more_ways", items: ["events_workshops", "group_buys", "rescue"] },
]);

/**
 * The public index's groups: articles only, each with its BUSINESS_GUIDES entry.
 * @returns {{ key: string, guides: typeof BUSINESS_GUIDES[number][] }[]}
 */
export function indexGuideGroups() {
  const byKey = Object.fromEntries(BUSINESS_GUIDES.map((g) => [g.nsKey, g]));
  return GUIDE_GROUPS.map((group) => ({
    key: group.key,
    guides: group.items.filter((k) => byKey[k]).map((k) => byKey[k]),
  })).filter((group) => group.guides.length > 0);
}

/** @param {string} slug */
export const guidePath = (slug) => `${GUIDES_INDEX_PATH}/${slug}`;
// The self-check guide's closed «what we do» section; the FAQ «?» links here.
export const SELF_CHECK_WHAT_WE_DO_ID = "what-we-do";

export const PHOTO_GUIDE_PATH = guidePath("product-photography");
export const REVIEWS_GUIDE_PATH = guidePath("asking-for-reviews");

/** Guides an organizer does not get: tools it lacks (no orders, products,
 * share / Google tiles or holiday reminder; 1/12/2026, MEH-4203, MEH-4423). */
const NOT_FOR_ORGANIZERS = new Set([
  "orders", "delivery_days", "rescue", "group_buys", "getting_paid",
  "product_pricing", "getting_found", "self_check", "seasonal_calendar",
]);

/**
 * The dashboard «מדריכים» card, by group (GUIDE_GROUPS). The orders, rescue and
 * group-buys guides are /join pages, not articles; the rescue one only while
 * bags are live. An empty group is left out.
 * @param {{ isOrganizer?: boolean }} [opts]
 * @returns {{ key: string, rows: { key: string, href: string, readMinutes: number }[] }[]}
 */
export function dashboardGuideGroups({ isOrganizer = false } = {}) {
  const byKey = Object.fromEntries(BUSINESS_GUIDES.map((g) => [g.nsKey, g]));
  /** @type {Record<string, { href: string, readMinutes: number } | null>} */
  const explainers = {
    orders: { href: ORDERS_GUIDE_PATH, readMinutes: 3 },
    group_buys: { href: GROUP_BUYS_GUIDE_PATH, readMinutes: 2 },
    rescue: rescueGuideLive() ? { href: RESCUE_GUIDE_PATH, readMinutes: 2 } : null,
  };
  /** @param {string} k */
  const row = (k) => {
    if (isOrganizer && NOT_FOR_ORGANIZERS.has(k)) return null;
    if (byKey[k]) return { key: k, href: guidePath(byKey[k].slug), readMinutes: byKey[k].readMinutes };
    const e = explainers[k];
    return e ? { key: k, ...e } : null;
  };
  return GUIDE_GROUPS.map((group) => ({
    key: group.key,
    rows: /** @type {{ key: string, href: string, readMinutes: number }[]} */ (
      group.items.map(row).filter(Boolean)
    ),
  })).filter((group) => group.rows.length > 0);
}

/** The /join explainers' card text on the guides index: each page's own
 * approved meta description (no new copy). Key paths from the message root. */
const EXPLAINER_PREVIEW = Object.freeze({
  orders: "seo.orders_guide.description",
  group_buys: "seo.group_buys_guide.description",
  rescue: "seo.rescue_guide.description",
});

/**
 * The public guides index, by group: the same rows as the dashboard card
 * (articles and the /join explainers), each with the message paths of its
 * title and preview. Sapir 22/12/2026: the explainers had no way in from the
 * public site but the dashboard and /join/tools.
 * @returns {{ key: string, cards: { slug: string, href: string, readMinutes: number, title: string, preview: string }[] }[]}
 */
export function indexGuideCards() {
  const byKey = Object.fromEntries(BUSINESS_GUIDES.map((g) => [g.nsKey, g]));
  return dashboardGuideGroups().map((group) => ({
    key: group.key,
    cards: group.rows.map((r) => {
      const article = byKey[r.key];
      return article
        ? { ...r, slug: article.slug, title: `guides.${article.nsKey}.title`, preview: `guides.${article.cardKey}` }
        : { ...r, slug: r.key, title: `dashboard.producer.guides.rows.${r.key}`, preview: EXPLAINER_PREVIEW[/** @type {keyof typeof EXPLAINER_PREVIEW} */ (r.key)] };
    }),
  }));
}

/**
 * Every dashboard guide row, in group order.
 * @param {{ isOrganizer?: boolean }} [opts]
 */
export function dashboardGuideRows(opts = {}) {
  return dashboardGuideGroups(opts).flatMap((group) => group.rows);
}
