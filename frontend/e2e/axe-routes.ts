/**
 * Module:   axe-routes
 * Purpose:  The one list of which pages the accessibility scan opens, and why
 *           each other page is left out. Every page under app/[locale]/ is in
 *           exactly one of the two lists, so a new page cannot skip the scan
 *           by being forgotten: until 23/12/2026 the list was hand-written
 *           inside the spec and held about 30 of 153 pages, and the first scan
 *           of the rest found six real faults (MEH-4467, Sapir 23/12
 *           «שלא נפספס דברים»).
 * Does NOT: open anything (e2e/flows/12-axe-a11y.spec.ts scans the pages,
 *           94-every-page-big-text.spec.ts enlarges their text,
 *           96-every-page-press-twice.spec.ts presses their buttons twice), or
 *           check that
 *           a page is reachable from a menu (DashboardPlacementGuard).
 * Related:  __tests__/AxeRouteCoverage.test.js fails a PR that adds a page
 *           and names it here nowhere · docs/ACCESSIBILITY.md.
 *
 * A new page: add it to the role that opens it. A page with a parameter
 * takes a `path` that every seeded database has, or `api` + `href` for an id
 * that changes per database. Only when it cannot be opened in the E2E run does
 * it go to NOT_SCANNED, with the reason.
 */

export type ScanEntry = {
  route: string;
  /** The address to open; the route itself when left out. */
  path?: string;
  /** A feed whose first stable row gives the id, and the address built from it. */
  api?: string;
  href?: (row: { id: string }) => string;
  /** Tab ids to open and scan too: a hidden panel is left out of the first scan. */
  tabs?: string[];
  /**
   * The page draws a small map of one business's points. Two points close
   * together overlap, and WCAG 2.5.8 excepts map pins, whose place is the
   * information («Essential», w3.org Understanding 2.5.8).
   */
  pinsMayOverlap?: boolean;
};

const at = (route: string): ScanEntry => ({ route });

/** Scanned by a test of their own in the spec, which fails to load when one of them has none. */
export const OWN_TEST: string[] = ["/", "/producers", "/producer/[id]", "/map", "/login", "/register"];

export const SCANNED: Record<"guest" | "producer" | "consumer" | "admin", ScanEntry[]> = {
  guest: [
    ...[
      "/contact",
      "/help",
      "/help/cancel",
      "/events",
      "/experiences",
      "/group-buys",
      "/categories",
      "/cart",
      "/recommend",
      "/producers/season",
      "/about",
      "/about/process",
      "/about/badges",
      "/about/why-local",
      "/about/for-businesses",
      "/about/for-businesses/guides",
      "/about/for-businesses/guides/asking-for-reviews",
      "/about/for-businesses/guides/business-story",
      "/about/for-businesses/guides/customer-messages",
      "/about/for-businesses/guides/delivery-days",
      "/about/for-businesses/guides/events-workshops",
      "/about/for-businesses/guides/getting-found",
      "/about/for-businesses/guides/getting-paid",
      "/about/for-businesses/guides/product-photography",
      "/about/for-businesses/guides/product-pricing",
      "/about/for-businesses/guides/seasonal-calendar",
      "/about/for-businesses/guides/self-check",
      "/about/for-businesses/guides/whatsapp-replies",
      "/join",
      "/join/pricing",
      "/join/orders",
      "/join/group-buys",
      "/join/tools",
      "/join/compare",
      "/join/check",
      "/accessibility",
      "/terms",
      "/terms/business",
      "/privacy",
      "/mcp",
      "/forgot-password",
      "/reset-password",
      "/verify-email",
      "/register/producer",
      "/register/organizer",
      "/account-deleted",
      "/business-gone",
      // Opened without their token, as a cut or expired link from an email or
      // a message opens them: the «link is not valid» state.
      "/claim",
      "/owner-invite",
      "/staff-invite",
      "/delivery-waitlist/host-confirm",
      "/delivery-waitlist/unsubscribe",
      "/freshness/confirm",
      "/holiday-hours/confirm",
      "/newsletter/confirm",
      "/newsletter/unsubscribe",
      "/oauth/authorize",
      "/order-destinations/verify",
      "/order/handover",
      "/unsubscribe/cart-reminders",
      "/unsubscribe/order-copies",
      "/unsubscribe/owner",
      "/unsubscribe/weekly",
    ].map(at),
    { route: "/[slug]", path: "/ruach-hasadeh", pinsMayOverlap: true },
    { route: "/[slug]/recipes/[recipe_id]", api: "/api/producers/ruach-hasadeh/recipes", href: (r) => `/ruach-hasadeh/recipes/${r.id}` },
    { route: "/producers/[category]", path: "/producers/bread" },
    { route: "/producers/[category]/[region]", path: "/producers/bread/haifa" },
    { route: "/producers/region/[region]", path: "/producers/region/haifa" },
    { route: "/producers/holiday/[holidaySlug]", path: "/producers/holiday/shavuot" },
    { route: "/join/for/[type]", path: "/join/for/cakes" },
    { route: "/join/check/s/[score]", path: "/join/check/s/80" },
    { route: "/stories/[slug]", path: "/stories/gindi-farm" },
    { route: "/organizers/[slug]", path: "/organizers/golden-organizer" },
    { route: "/events/[id]", api: "/api/events", href: (r) => `/events/${r.id}` },
    { route: "/experiences/[id]", api: "/api/experiences", href: (r) => `/experiences/${r.id}` },
    { route: "/group-buys/[id]", api: "/api/group-buys", href: (r) => `/group-buys/${r.id}`, pinsMayOverlap: true },
  ],
  producer: [
    ...[
      "/producer/dashboard",
      "/producer/dashboard/billing",
      "/producer/dashboard/edit",
      "/producer/dashboard/events",
      "/producer/dashboard/events/new",
      "/producer/dashboard/experiences",
      "/producer/dashboard/experiences/new",
      "/producer/dashboard/google-profile",
      "/producer/dashboard/group-buys",
      "/producer/dashboard/insights",
      "/producer/dashboard/offer",
      "/producer/dashboard/orders",
      "/producer/dashboard/orders/day",
      "/producer/dashboard/orders/new",
      "/producer/dashboard/qr-card",
      "/producer/dashboard/recipes",
      "/producer/dashboard/reviews",
      "/producer/dashboard/share",
      "/producer/dashboard/tools",
      "/producer/dashboard/whats-new",
      "/settings",
    ].map(at),
    { route: "/producer/dashboard/orders/preview", pinsMayOverlap: true },
    // The demo owner's own business (backend/app/demo_seed), so the form opens.
    { route: "/producer/dashboard/recipes/[id]/edit", api: "/api/producers/ruach-hasadeh/recipes", href: (r) => `/producer/dashboard/recipes/${r.id}/edit` },
  ],
  consumer: ["/favorites", "/settings", "/my-orders"].map(at),
  admin: [
    ...[
      "/admin",
      "/admin/ai-visibility",
      "/admin/analytics",
      "/admin/emails",
      "/admin/audit-log",
      "/admin/billing",
      "/admin/category-requests",
      "/admin/content",
      "/admin/copy",
      "/admin/experiences",
      "/admin/group-buys",
      "/admin/help",
      "/admin/kashrut",
      "/admin/name-change-requests",
      "/admin/outreach",
      "/admin/producers",
      "/admin/producers/new",
      "/admin/recipes",
      "/admin/reports",
      "/admin/reviews",
      "/admin/settings",
      "/admin/social-posts",
      "/admin/testimonials",
      "/admin/users",
      "/admin/videos",
      "/admin/whatsapp-failures",
    ].map(at),
    { route: "/admin/producers/[id]/edit", api: "/api/producers", href: (r) => `/admin/producers/${r.id}/edit`, tabs: ["products", "delivery", "events", "owner", "badges", "orders", "tools"].map((t) => `admin-edit-tab-${t}`) },
  ],
};

export type SweepRole = keyof typeof SCANNED;

/** Every address of a role that can be written down: no id from a feed. */
export function fixedPages(role: SweepRole): string[] {
  const own = role === "guest" ? OWN_TEST.filter((route) => !route.includes("[")) : [];
  return [...own, ...SCANNED[role].filter((e) => !e.api).map((e) => e.path ?? e.route)];
}

const FLAG_OFF = "a 404 in the E2E build, which runs with the rescue pilot off";
const REDIRECT = "only redirects; the page it lands on is scanned";
const DEV = "a developer page, not shown to anyone on the live site";
const TOKEN = "needs a one-time token that a run would have to mint first";

export const NOT_SCANNED: Record<string, string> = {
  "/rescue": FLAG_OFF,
  "/rescue/[offerId]": FLAG_OFF,
  "/join/rescue": FLAG_OFF,
  "/producer/dashboard/rescue": FLAG_OFF,
  "/producer/dashboard/rescue/counter-card": FLAG_OFF,
  "/producer/dashboard/rescue/schedule": FLAG_OFF,
  "/my-group-buys": REDIRECT,
  "/messages": REDIRECT,
  "/p/[slug]": REDIRECT,
  "/producer/dashboard/followers": REDIRECT,
  "/producer/dashboard/preview": "shows only to an owner whose business is not approved yet; the demo owner's is, and is sent on",
  "/dev/components": DEV,
  "/dev/viewport": DEV,
  "/dev/viewport-home": DEV,
  "/c/[token]": TOKEN,
  "/v/[token]": TOKEN,
  "/claim/[token]": TOKEN,
  "/draft-preview/[token]": TOKEN,
  "/favorites/shared/[token]": TOKEN,
  "/owner-invite/[token]": TOKEN,
  "/registration/[token]": TOKEN,
  "/staff-invite/[token]": TOKEN,
  "/order/[id]": "needs an order placed in the run, with its #t= token or its customer's login",
  "/producers/diet/[dietSlug]": "a 404 until enough seeded businesses carry the diet",
  "/producer/dashboard/events/[id]/edit": "needs an event of the demo owner, and the public feed holds every business's; /events/new scans the same EventForm, empty",
  "/producer/dashboard/experiences/[id]/edit": "needs a workshop of the demo owner, and the public feed holds every business's; /experiences/new scans the same ExperienceForm, empty",
};
