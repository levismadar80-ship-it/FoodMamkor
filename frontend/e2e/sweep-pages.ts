/**
 * Module:   sweep-pages
 * Purpose:  The pages a check walks, taken from axe-routes.ts (the one list of
 *           the site's pages) and not written again in the check. A new page
 *           enters every sweep below by itself; until this file each sweep held
 *           its own list, and a page added later was in none of them.
 * How:      sweepPages(name, role) = every fixed address of the role, minus
 *           NOT_YET[name][role]: the pages that check does not open yet. To
 *           cover a page, delete its row and run the check on it.
 * Does NOT: open a page whose address is built from a feed (axe-routes `api`):
 *           _every-page.ts resolvePath does that, inside a test.
 * Related:  axe-routes.ts · AxeRouteCoverage.test.js (a page in no list fails) ·
 *           SweepPages.test.js (NOT_YET only shrinks; no new list by hand)
 */
import { fixedPages, type SweepRole } from "./axe-routes";

/** Pages a check does not open yet, each list only gets shorter. */
export const NOT_YET = {
  "small-targets": {
    guest: [
      "/help", "/help/cancel", "/cart", "/about/for-businesses/guides/asking-for-reviews",
      "/about/for-businesses/guides/business-story", "/about/for-businesses/guides/customer-messages",
      "/about/for-businesses/guides/delivery-days", "/about/for-businesses/guides/events-workshops",
      "/about/for-businesses/guides/getting-found", "/about/for-businesses/guides/getting-paid",
      "/about/for-businesses/guides/product-photography", "/about/for-businesses/guides/seasonal-calendar",
      "/about/for-businesses/guides/whatsapp-replies", "/join/compare", "/accessibility", "/terms", "/terms/business",
      "/privacy", "/mcp", "/forgot-password", "/reset-password", "/verify-email", "/account-deleted",
      "/business-gone", "/claim", "/owner-invite", "/staff-invite", "/delivery-waitlist/host-confirm",
      "/delivery-waitlist/unsubscribe", "/freshness/confirm", "/holiday-hours/confirm", "/newsletter/confirm",
      "/newsletter/unsubscribe", "/oauth/authorize", "/order-destinations/verify", "/order/handover",
      "/unsubscribe/cart-reminders", "/unsubscribe/order-copies", "/unsubscribe/owner", "/unsubscribe/review-requests", "/unsubscribe/weekly",
      "/producers/bread", "/producers/bread/haifa", "/producers/region/haifa", "/producers/holiday/shavuot",
      "/join/for/cakes", "/join/check/s/80", "/stories/gindi-farm", "/organizers/golden-organizer",
    ],
    admin: [
      "/admin/ai-visibility", "/admin/analytics", "/admin/emails", "/admin/audit-log", "/admin/billing",
      "/admin/category-requests", "/admin/copy", "/admin/help", "/admin/name-change-requests", "/admin/social-posts",
      "/admin/testimonials", "/admin/videos", "/admin/whatsapp-failures",
    ],
  },
  "cut-labels": {
    guest: [
      "/help", "/help/cancel", "/categories", "/cart", "/recommend", "/producers/season", "/about/process",
      "/about/badges", "/about/why-local", "/about/for-businesses/guides/asking-for-reviews",
      "/about/for-businesses/guides/business-story", "/about/for-businesses/guides/customer-messages",
      "/about/for-businesses/guides/delivery-days", "/about/for-businesses/guides/events-workshops",
      "/about/for-businesses/guides/getting-found", "/about/for-businesses/guides/getting-paid",
      "/about/for-businesses/guides/product-photography", "/about/for-businesses/guides/product-pricing",
      "/about/for-businesses/guides/seasonal-calendar", "/about/for-businesses/guides/self-check",
      "/about/for-businesses/guides/whatsapp-replies", "/join/orders", "/join/group-buys", "/join/compare",
      "/join/check", "/accessibility", "/terms", "/terms/business", "/privacy", "/mcp", "/forgot-password",
      "/reset-password", "/verify-email", "/register/organizer", "/account-deleted", "/business-gone", "/claim",
      "/owner-invite", "/staff-invite", "/delivery-waitlist/host-confirm", "/delivery-waitlist/unsubscribe",
      "/freshness/confirm", "/holiday-hours/confirm", "/newsletter/confirm", "/newsletter/unsubscribe",
      "/oauth/authorize", "/order-destinations/verify", "/order/handover", "/unsubscribe/cart-reminders",
      "/unsubscribe/order-copies", "/unsubscribe/owner", "/unsubscribe/review-requests", "/unsubscribe/weekly", "/ruach-hasadeh", "/producers/bread",
      "/producers/bread/haifa", "/producers/region/haifa", "/producers/holiday/shavuot", "/join/for/cakes",
      "/join/check/s/80", "/stories/gindi-farm", "/organizers/golden-organizer",
    ],
  },
  "dark-contrast": {
    guest: [
      "/map", "/login", "/register", "/help", "/help/cancel", "/events", "/experiences", "/group-buys", "/categories",
      "/cart", "/recommend", "/producers/season", "/about/process", "/about/badges", "/about/why-local",
      "/about/for-businesses", "/about/for-businesses/guides", "/about/for-businesses/guides/asking-for-reviews",
      "/about/for-businesses/guides/business-story", "/about/for-businesses/guides/customer-messages",
      "/about/for-businesses/guides/delivery-days", "/about/for-businesses/guides/events-workshops",
      "/about/for-businesses/guides/getting-found", "/about/for-businesses/guides/getting-paid",
      "/about/for-businesses/guides/product-photography", "/about/for-businesses/guides/product-pricing",
      "/about/for-businesses/guides/seasonal-calendar", "/about/for-businesses/guides/self-check",
      "/about/for-businesses/guides/whatsapp-replies", "/join/orders", "/join/group-buys", "/join/tools",
      "/join/compare", "/join/check", "/accessibility", "/terms", "/terms/business", "/privacy", "/mcp",
      "/forgot-password", "/reset-password", "/verify-email", "/register/producer", "/register/organizer",
      "/account-deleted", "/business-gone", "/claim", "/owner-invite", "/staff-invite",
      "/delivery-waitlist/host-confirm", "/delivery-waitlist/unsubscribe", "/freshness/confirm",
      "/holiday-hours/confirm", "/newsletter/confirm", "/newsletter/unsubscribe", "/oauth/authorize",
      "/order-destinations/verify", "/order/handover", "/unsubscribe/cart-reminders", "/unsubscribe/order-copies",
      "/unsubscribe/owner", "/unsubscribe/review-requests", "/unsubscribe/weekly", "/ruach-hasadeh", "/producers/bread", "/producers/bread/haifa",
      "/producers/region/haifa", "/producers/holiday/shavuot", "/join/check/s/80", "/stories/gindi-farm",
      "/organizers/golden-organizer",
    ],
  },
  "type-and-overflow": {
    guest: [
      "/", "/producers", "/map", "/login", "/register", "/contact", "/events", "/experiences", "/group-buys",
      "/categories", "/cart", "/recommend", "/producers/season", "/about/badges", "/join/pricing", "/join/orders",
      "/join/group-buys", "/join/check", "/terms/business", "/mcp", "/forgot-password", "/reset-password",
      "/verify-email", "/register/organizer", "/account-deleted", "/business-gone", "/claim", "/owner-invite",
      "/staff-invite", "/delivery-waitlist/host-confirm", "/delivery-waitlist/unsubscribe", "/freshness/confirm",
      "/holiday-hours/confirm", "/newsletter/confirm", "/newsletter/unsubscribe", "/oauth/authorize",
      "/order-destinations/verify", "/order/handover", "/unsubscribe/cart-reminders", "/unsubscribe/order-copies",
      "/unsubscribe/owner", "/unsubscribe/review-requests", "/unsubscribe/weekly", "/ruach-hasadeh", "/producers/bread", "/producers/bread/haifa",
      "/producers/region/haifa", "/producers/holiday/shavuot", "/join/for/cakes", "/join/check/s/80",
      "/stories/gindi-farm", "/organizers/golden-organizer",
    ],
  },
  assistant: {
    guest: [
      "/login", "/register", "/contact", "/help/cancel", "/categories", "/cart", "/recommend", "/producers/season",
      "/about/process", "/about/badges", "/about/why-local", "/about/for-businesses", "/about/for-businesses/guides",
      "/about/for-businesses/guides/asking-for-reviews", "/about/for-businesses/guides/business-story",
      "/about/for-businesses/guides/customer-messages", "/about/for-businesses/guides/delivery-days",
      "/about/for-businesses/guides/events-workshops", "/about/for-businesses/guides/getting-found",
      "/about/for-businesses/guides/getting-paid", "/about/for-businesses/guides/product-photography",
      "/about/for-businesses/guides/product-pricing", "/about/for-businesses/guides/seasonal-calendar",
      "/about/for-businesses/guides/self-check", "/about/for-businesses/guides/whatsapp-replies", "/join/pricing",
      "/join/orders", "/join/group-buys", "/join/tools", "/join/compare", "/join/check", "/accessibility", "/terms",
      "/terms/business", "/privacy", "/mcp", "/forgot-password", "/reset-password", "/verify-email",
      "/register/producer", "/register/organizer", "/account-deleted", "/business-gone", "/claim", "/owner-invite",
      "/staff-invite", "/delivery-waitlist/host-confirm", "/delivery-waitlist/unsubscribe", "/freshness/confirm",
      "/holiday-hours/confirm", "/newsletter/confirm", "/newsletter/unsubscribe", "/oauth/authorize",
      "/order-destinations/verify", "/order/handover", "/unsubscribe/cart-reminders", "/unsubscribe/order-copies",
      "/unsubscribe/owner", "/unsubscribe/review-requests", "/unsubscribe/weekly", "/ruach-hasadeh", "/producers/bread", "/producers/bread/haifa",
      "/producers/region/haifa", "/producers/holiday/shavuot", "/join/for/cakes", "/join/check/s/80",
      "/stories/gindi-farm", "/organizers/golden-organizer",
    ],
  },
} satisfies Record<string, Partial<Record<SweepRole, string[]>>>;

export type Sweep = keyof typeof NOT_YET;

export function sweepPages(sweep: Sweep, role: SweepRole = "guest"): string[] {
  const left: string[] = (NOT_YET[sweep] as Partial<Record<SweepRole, string[]>>)[role] ?? [];
  return fixedPages(role).filter((page) => !left.includes(page));
}
