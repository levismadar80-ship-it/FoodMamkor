/**
 * Module:   list-screens
 * Purpose:  The one list of the screens that show a list a person or a business
 *           fills (orders, workshops, reviews…), for the check that opens each
 *           with 0, 1 and many rows: flows/103-lists-none-one-many.spec.ts.
 * How:      a row names the page, the read its rows come from (`feed`, and
 *           `key` when they sit inside an object) and the field that holds a
 *           row's name on screen. The rows are the server's own first row,
 *           copied, or the row its contract describes (contract-row.ts).
 * NOT_YET:  screens with a list that the check does not open, each with what it
 *           needs. Only gets shorter (__tests__/ListScreens.test.js).
 * Does NOT: hold a list that never changes with use (questions, categories).
 */
import type { SweepRole } from "./axe-routes";
import { israelToday } from "../lib/israel-date";
import SHARED from "../lib/server-constants.json";
import { MANY, NONE } from "./flows/_delivery-days-shared";

export type ListScreen = {
  route: string;
  role: SweepRole;
  /** A seeded business other than the role's own, because the role's list is empty. */
  owner?: string;
  /** Why the page says nothing about this list while it is empty. */
  quiet?: string;
  /** Only in a run that opens EXAMPLE_PAGES (axe-routes.ts): the surprise bags are off in the others. */
  example?: true;
  /** The server paints its own rows first (lib/server-first-json.js), and the check's rows replace them. */
  serverFirst?: true;
  /** A public page that is there only with the same switch, when the screen itself never answers 404. */
  flag?: string;
  /** The path under /api of the read that brings the rows; «*» stands for an id. */
  feed: string;
  key?: string;
  /** A second read that holds the same rows under the same key: the page shows what is in both. */
  also?: string;
  /** The read is a POST, because it carries the link's token. */
  method?: "POST";
  /** The most rows to try: what the server lets in, or enough for a second page. Forty without it. */
  most?: number;
  /** An order always has a line, so there is no empty list to open. */
  fewest?: 1;
  /** The rows are also in the browser, as this business's cart (lib/order-cart-saved.js). */
  cartOf?: string;
  /** The field that holds what a person calls the row; «producer.name» for one inside it. Every row has it or `counted`. */
  name?: string;
  /** The whole row, for a read whose contract describes none. */
  row?: Record<string, unknown>;
  /** The test id of a row that has no name, only days or sums: the rows are counted by it. */
  counted?: string;
  /** The test ids of what opens a list that starts closed, and of the list itself: Safari leaves out words with no height to show in. */
  opener?: { press: string; shows: string };
  /** Why one row alone is shown without its name. */
  alone?: string;
  /** A business page's id goes in the address: the read that knows it. */
  idFrom?: string;
  /** Other lists of the page that are not screens of this check, left empty with it. */
  bare?: string[];
  /** Another read of the page and what to change in it, for a list shown only then. */
  given?: { feed: string; change: Record<string, unknown> };
  /** Only the read with these parameters is answered. */
  query?: Record<string, string>;
  /** What to change in the row, the server's own or the one contract-row.ts makes, so that the screen draws it: a real one may be folded away. */
  sample?: Record<string, unknown>;
  /** Other fields that keep two copies of one row from being the same row. */
  own?: Record<string, (n: number) => unknown>;
};

const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
/** An ended group buy is in the owner's closed «ended» section, so a run whose newest one has ended showed no row (staging, 1/1/2027). */
const OPEN_GROUP_BUY = { status: "open", deadline: inHours(48) };
/** The seed's orders were added by the business, so no buyer has one. */
const BUYER_ORDER = { status: "confirmed", slot_start: inHours(24), slot_end: inHours(26) };

const LINES = SHARED.order_max_lines;
const PAGE = { role: "producer", route: "/producer/dashboard/orders/preview" } as const;
const INSIGHTS = { role: "producer", route: "/producer/dashboard/insights", feed: "/producers/me/analytics" } as const;
/** The months and the receipts are read only once a business is charged. */
const CHARGED = { role: "producer", route: "/producer/dashboard/billing", quiet: "nothing is said before the first month or receipt", given: { feed: "/producers/me/billing/account", change: { state: "active" } } } as const;
const TAB = { role: "admin", route: "/admin/producers/[id]/edit?tab=events", idFrom: "/producers/by-slug/ruach-hasadeh" } as const;
const monthsAgo = (n: number) => new Date(Date.UTC(2030, -n, 1)).toISOString().slice(0, 7);
const ORDERS = { role: "producer", owner: MANY.owner } as const;

export const LIST_SCREENS: ListScreen[] = [
  { ...ORDERS, route: "/producer/dashboard/orders", feed: "/producers/me/product-orders/board", key: "orders", name: "customer_name" },
  { ...ORDERS, route: "/producer/dashboard/orders/day", feed: "/producers/me/product-orders", key: "orders", query: { status: "confirmed" }, name: "customer_name" },
  { ...ORDERS, route: "/producer/dashboard/orders?tab=customers", feed: "/producers/me/product-orders/customers", key: "customers", name: "name", own: { phone: (n) => `05000${String(n).padStart(5, "0")}` } },
  { ...ORDERS, route: "/producer/dashboard/orders/new", feed: "/producers/me/order-menu/preview", also: "/producers/*", key: "products", name: "name" },
  { role: "consumer", route: "/my-orders", feed: "/users/me/product-orders", key: "orders", name: "producer_name", sample: BUYER_ORDER },
  { role: "consumer", route: "/my-orders", feed: "/rescue/orders/history", name: "producer_name", sample: { status: "handed" } },
  { role: "consumer", route: "/my-orders", feed: "/users/me/group-buys", key: "group_buys", name: "title" },
  { role: "consumer", route: "/favorites", feed: "/users/me/favorites", name: "producer.name", own: { producer_id: uuid } },
  { role: "consumer", route: "/favorites", feed: "/users/me/saved", key: "recipes", name: "title", sample: { producer_slug: "ruach-hasadeh", image_url: "/apple-touch-icon.png" } },
  { role: "consumer", route: "/favorites", feed: "/users/me/saved", key: "events", name: "title" },
  { role: "consumer", route: "/favorites", feed: "/users/me/saved", key: "experiences", name: "title" },
  { role: "guest", route: "/cart", cartOf: NONE.slug, feed: "/producers/*/order-menu", key: "products", name: "name", most: LINES, own: { variants: () => [] } },
  { role: "guest", example: true, route: "/order/[id]", method: "POST", feed: "/product-orders/status", key: "items", name: "name", most: LINES, fewest: 1 },
  { role: "guest", route: "/map", feed: "/producers", opener: { press: "map-sheet-handle", shows: "map-sheet-content" }, name: "name", own: { slug: (n) => `row-${n}` } },
  { role: "guest", route: "/producers?q=לחם", feed: "/producers", name: "name", own: { slug: (n) => `row-${n}` } },
  // The home page asks for its first cards only; the rest are behind the link to /producers.
  { role: "guest", route: "/?city=חיפה", feed: "/producers", name: "name", most: 24, own: { slug: (n) => `row-${n}` } },
  // A town in the address: without one these lists come drawn by the server, where a test can't change the rows.
  { role: "guest", route: "/events?city=חיפה", feed: "/events", name: "title" },
  { role: "guest", route: "/experiences?city=חיפה", feed: "/experiences", name: "title" },
  { role: "guest", route: "/group-buys?city=חיפה", feed: "/group-buys", name: "title", serverFirst: true },
  { role: "guest", example: true, route: "/rescue", feed: "/rescue/offers", name: "producer.name", serverFirst: true },
  { role: "producer", route: "/producer/dashboard/events", feed: "/events/mine", name: "title" },
  { role: "producer", route: "/producer/dashboard/experiences", feed: "/experiences/mine", name: "title" },
  { role: "producer", route: "/producer/dashboard/group-buys", feed: "/producers/me/group-buys", name: "title", sample: OPEN_GROUP_BUY },
  { role: "producer", route: "/producer/dashboard/recipes", feed: "/producers/me/recipes", name: "title" },
  { role: "producer", route: "/producer/dashboard/reviews", feed: "/reviews", name: "user_name" },
  { role: "producer", route: "/producer/dashboard/edit?group=products#products", feed: "/producers/me/products", name: "name" },
  // The business page as customers see it, drawn in the browser here.
  { role: "producer", route: "/producer/dashboard/orders/preview", feed: "/producers/*", key: "products", name: "name", quiet: "a business page with no products leaves the section out" },
  { ...PAGE, feed: "/producers/ruach-hasadeh/recipes", name: "title", quiet: "a business page with no recipes leaves the section out" },
  { ...PAGE, feed: "/producers/*/reviews", key: "reviews", name: "user_name", quiet: "ReviewsSection.jsx (MEH-2634): with no reviews there is no heading and no empty line" },
  { ...INSIGHTS, key: "top_cities", name: "city", row: { city: "", count: 3 } },
  { ...INSIGHTS, key: "coverage_requests", name: "city", row: { city: "", count: 3 }, given: { feed: "/producers/me", change: { coverage_cta_enabled: true } } },
  { ...INSIGHTS, key: "pickup_hosts", name: "email", row: { email: "", city: "חיפה" }, quiet: "PickupHostsCard: shown only once somebody offered" },
  { ...CHARGED, feed: "/producers/me/billing/statements", counted: "billing-summary", own: { month: monthsAgo }, sample: { status: "sent" } },
  { ...CHARGED, feed: "/producers/me/billing/receipts", name: "number", sample: { document_url: "https://example.com/r" } },
  { role: "producer", example: true, flag: "/rescue", route: "/producer/dashboard/rescue", feed: "/producers/me/rescue/offers", name: "item_name", bare: ["/producers/me/rescue/orders", "/producers/me/rescue/schedules"], sample: { status: "active", date: israelToday(), pickup_start: inHours(-1), pickup_end: inHours(1), leftover: 0 } },
  { role: "producer", example: true, flag: "/rescue", route: "/producer/dashboard/rescue/schedule", feed: "/producers/me/rescue/schedules", name: "label", own: { producer_location_id: uuid }, sample: { exact: true }, alone: "RescueScheduleForm.jsx: with one pickup point there is nothing to tell apart" },
  { role: "producer", route: "/producer/dashboard/tools", feed: "/producers/me/staff", key: "staff", name: "email", most: 10, opener: { press: "staff-open", shows: "staff-card" } },
  { role: "consumer", route: "/settings?tab=security", feed: "/oauth/connections", name: "app_name" },
  // What waits for a decision is one row for each kind (ApprovalsStart.jsx); the licences are the list here.
  { role: "admin", route: "/admin", feed: "/admin/license-expiry-reminders", key: "rows", name: "name", own: { producer_id: uuid }, sample: { days_remaining: 9 }, quiet: "AdminLicenceExpiry.jsx: the home page lists only what needs a decision" },
  { ...TAB, feed: "/admin/producers/*/events", name: "title" },
  { ...TAB, feed: "/admin/producers/*/experiences", name: "title" },
  { ...TAB, feed: "/admin/producers/*/posts", name: "body" },
  { ...TAB, feed: "/admin/producers/*/faqs", name: "question" },
  { role: "admin", route: "/admin/ai-visibility", feed: "/admin/ai-visibility/runs", key: "runs", name: "business", row: { status: "done", answers: 20, gemini_calls: 10, claude_calls: 10, models: {}, error: null, created_at: inHours(-1) } },
  { role: "admin", route: "/admin/settings", feed: "/admin/checklist-items", name: "label", sample: { active: true }, quiet: "the review checklist always has rows: one is retired, never deleted" },
  { role: "admin", route: "/admin/analytics", feed: "/admin/analytics", key: "top_producers", name: "name", row: { favorites: 3 } },
  { role: "admin", route: "/admin/billing", feed: "/admin/billing/overview", key: "rows", name: "name", own: { producer_id: uuid } },
  { role: "admin", route: "/admin/producers", feed: "/admin/producers", name: "name" },
  { role: "admin", route: "/admin/users", feed: "/admin/users", name: "name" },
  { role: "admin", route: "/admin/reviews", feed: "/admin/reviews", name: "user_name" },
  { role: "admin", route: "/admin/group-buys", feed: "/admin/group-buys", name: "title" },
  { role: "admin", route: "/admin/experiences", feed: "/admin/experiences", name: "title" },
  { role: "admin", route: "/admin/recipes", feed: "/admin/recipes", name: "title" },
  { role: "admin", route: "/admin/outreach", feed: "/admin/outreach", name: "name" },
  { role: "admin", route: "/admin/content", feed: "/admin/categories", name: "name", own: { is_system: () => false } },
  { role: "admin", route: "/admin/kashrut", feed: "/admin/kashrut", name: "producer_name" },
  { role: "admin", route: "/admin/name-change-requests", feed: "/admin/name-change-requests", name: "requested_name" },
  { role: "admin", route: "/admin/category-requests", feed: "/admin/category-requests", name: "requested_name", row: { count: 1, examples: ["גבינות"], requests: [{ id: uuid(900), producer_id: null, producer_name: null, status: "pending", admin_notes: null, created_at: "2026-01-05T10:00:00+00:00", reviewed_at: null }] } },
  { role: "admin", route: "/admin/requests", feed: "/admin/requests", name: "name", sample: { source: "contact", answered_at: null } },
  { role: "admin", route: "/admin/reports", feed: "/admin/reports", name: "producer_name", own: { producer_id: uuid } },
  { role: "admin", route: "/admin/audit-log", feed: "/admin/audit-log", key: "items", name: "actor_email", most: 60, row: { action: "POST /admin/producers/{producer_id}/approve", target_type: "producer", target_id: uuid(900), target_name: "בית עסק", details: null, created_at: "2026-01-05T10:00:00+00:00" } },
  { role: "admin", route: "/admin/emails", feed: "/admin/emails", key: "items", name: "business_name", most: 60 },
  { role: "admin", route: "/admin/social-posts", feed: "/admin/social-posts", name: "producer_name", sample: { status: "queued", producer_id: uuid(900) } },
  { role: "admin", route: "/admin/testimonials", feed: "/admin/testimonials", name: "producer_name", own: { producer_id: uuid } },
  { role: "admin", route: "/admin/videos", feed: "/admin/videos/pending", name: "producer_name", own: { producer_id: uuid } },
  { role: "admin", route: "/admin/whatsapp-failures", feed: "/admin/whatsapp/failed", name: "to_phone", sample: { status: "failed" } },
  { role: "admin", route: "/admin/whatsapp-failures", feed: "/admin/whatsapp/blocked", name: "to_phone", sample: { status: "window_expired" }, quiet: "WhatsappBlockedSection.jsx: shown only when a number is blocked" },
];

/**
 * Pages drawn by the same component as a row of LIST_SCREENS (ProducerDetail:
 * products, recipes and reviews), with the rows already in the server's answer.
 */
export const SAME_SCREEN: Record<string, string> = Object.fromEntries(
  ["/[slug]", "/producer/[id]", "/v/[token]", "/draft-preview/[token]"].map((route) => [route, "/producer/dashboard/orders/preview"]),
);

/** The id of the n-th copy. */
export function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

/**
 * Pages whose list the server draws, where a browser test can't change the
 * rows. __tests__/ServerListsNoneOneMany.test.jsx runs each with 0, 1 and 40.
 */
export const SERVER_LISTS: string[] = [
  "/producers/[category]", "/producers/[category]/[region]", "/producers/region/[region]", "/producers/diet/[dietSlug]",
  "/producers/holiday/[holidaySlug]", "/producers/season", "/organizers/[slug]", "/favorites/shared/[token]",
];

/**
 * Screens with a list the check does not open yet, and what it needs. Only gets
 * shorter: to take a row off, add the screen above.
 */
export const LISTS_NOT_YET: Record<string, string> = {};

/** Pages with no list of their own that grows with use: one record, a form, a text or a fixed list. */
export const NO_LIST: string[] = [
  "/login", "/register", "/contact", "/help", "/help/cancel", "/categories", "/recommend",
  "/about", "/about/process", "/about/badges", "/about/why-local", "/about/for-businesses", "/about/for-businesses/guides",
  "/about/for-businesses/guides/asking-for-reviews", "/about/for-businesses/guides/business-story",
  "/about/for-businesses/guides/customer-messages", "/about/for-businesses/guides/delivery-days",
  "/about/for-businesses/guides/events-workshops", "/about/for-businesses/guides/getting-found",
  "/about/for-businesses/guides/getting-paid", "/about/for-businesses/guides/product-photography",
  "/about/for-businesses/guides/product-pricing", "/about/for-businesses/guides/seasonal-calendar",
  "/about/for-businesses/guides/self-check", "/about/for-businesses/guides/whatsapp-replies",
  "/join", "/join/pricing", "/join/orders", "/join/group-buys", "/join/tools", "/join/compare", "/join/check", "/join/rescue",
  "/join/for/[type]", "/join/check/s/[score]", "/accessibility", "/terms", "/terms/business", "/privacy", "/mcp",
  "/forgot-password", "/reset-password", "/verify-email", "/register/producer", "/register/producer?way=form", "/register/organizer", "/account-deleted",
  "/business-gone", "/claim", "/claim/[token]", "/c/[token]", "/owner-invite", "/owner-invite/[token]", "/staff-invite",
  "/staff-invite/[token]", "/delivery-waitlist/host-confirm", "/delivery-waitlist/unsubscribe", "/freshness/confirm",
  "/holiday-hours/confirm", "/newsletter/confirm", "/newsletter/unsubscribe", "/oauth/authorize", "/order-destinations/verify",
  "/order/handover", "/unsubscribe/cart-reminders", "/unsubscribe/order-copies", "/unsubscribe/owner", "/unsubscribe/weekly",
  "/[slug]/recipes/[recipe_id]", "/stories/[slug]", "/events/[id]", "/experiences/[id]", "/group-buys/[id]", "/rescue/[offerId]",
  "/registration/[token]", "/producer/dashboard", "/dev/viewport", "/dev/viewport-home",
  "/producer/dashboard/events/new", "/producer/dashboard/events/[id]/edit", "/producer/dashboard/experiences/new",
  "/producer/dashboard/experiences/[id]/edit", "/producer/dashboard/recipes/[id]/edit", "/producer/dashboard/google-profile",
  "/producer/dashboard/offer", "/producer/dashboard/punch-card", "/producer/dashboard/qr-card", "/producer/dashboard/share",
  "/producer/dashboard/whats-new", "/producer/dashboard/rescue/counter-card",
  "/admin/copy", "/admin/help", "/admin/producers/new",
  "/admin/approvals", // one item on the screen at a time
  "/surprise", // one card at a time; 0, 1 and many cards: __tests__/SurpriseDeck.test.jsx
];
