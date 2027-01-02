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
 * that changes per database. A page that opens only from a personal link or
 * with a row a run has to make goes to EXAMPLE_PAGES, a page that only sends
 * the visitor on to REDIRECTS. NOT_SCANNED is for a page no built site opens.
 */
import fs from "node:fs";
import path from "node:path";

export type Role = "guest" | "producer" | "consumer" | "admin";

export type ScanEntry = {
  route: string;
  /** The address to open; the route itself when left out. */
  path?: string;
  /** A feed whose first stable row gives the id, and the address built from it. */
  api?: string;
  href?: (row: { id: string }) => string;
  /** Where the browser stands once the page is up: a link page takes its token out of the address (MEH-3526). */
  lands?: string;
  /** Only text: there is nothing to focus or press on it. */
  noControls?: boolean;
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

export const SCANNED: Record<Role, ScanEntry[]> = {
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
      "/surprise",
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
      "/register/producer?way=form",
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
      "/producer/dashboard/punch-card",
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
      "/admin/approvals",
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
      "/admin/requests",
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

/** Written by backend/scripts/example_links.py in the nightly job «Every form (nightly)»: route, tab, address. */
// The sweeps in scripts/ import this file with plain node, which has no __dirname in a module.
const HERE = typeof __dirname === "undefined" ? "frontend/e2e" : __dirname;
const EXAMPLES_FILE = path.join(HERE, ".auth", "example-links.tsv");
export const EXAMPLE_LINKS: Record<string, string> = Object.fromEntries(
  (fs.existsSync(EXAMPLES_FILE) ? fs.readFileSync(EXAMPLES_FILE, "utf8") : "").split("\n").filter((l) => l.startsWith("/")).map((l) => l.split("\t")),
);

/**
 * Pages that open only in a run that made their example: a personal link, an
 * order, a row of the demo owner, or the rescue pages, whose flag that job turns
 * on. Everywhere else the page would be a 404 or «the link is not valid», so
 * pagesOf() leaves them out there.
 */
export const EXAMPLE_PAGES: Record<Role, ScanEntry[]> = {
  guest: [
    "/rescue",
    "/rescue/[offerId]",
    "/join/rescue",
    "/v/[token]",
    "/draft-preview/[token]",
    "/favorites/shared/[token]",
    "/registration/[token]",
    "/order/[id]",
    "/producers/diet/[dietSlug]",
    "/dev/viewport-home",
  ].map(at).concat([
    { route: "/dev/viewport", noControls: true },
    { route: "/c/[token]", lands: "/claim" },
    { route: "/claim/[token]", lands: "/claim" },
    { route: "/owner-invite/[token]", lands: "/owner-invite" },
  ]),
  producer: [
    "/producer/dashboard/rescue",
    "/producer/dashboard/rescue/counter-card",
    "/producer/dashboard/rescue/schedule",
    "/producer/dashboard/events/[id]/edit",
    "/producer/dashboard/experiences/[id]/edit",
  ].map(at),
  consumer: [{ route: "/staff-invite/[token]", lands: "/staff-invite" }], // the invited address is the demo consumer's
  admin: [],
};

/** Playwright's test details of a page that needs its example: the nightly job runs `--grep @example`. */
export const EXAMPLE = { tag: "@example" };

/** The pages a role can open in this run. */
export const pagesOf = (role: Role): Array<ScanEntry & { details?: typeof EXAMPLE }> => [
  ...SCANNED[role],
  ...(Object.keys(EXAMPLE_LINKS).length > 0 ? EXAMPLE_PAGES[role].map((entry) => ({ ...entry, details: EXAMPLE })) : []),
];

/** Pages that draw nothing and only send the visitor on. Spec 12 checks where each one lands. */
export const REDIRECTS: Record<string, { from?: string; to: string; role: Role }> = {
  "/my-group-buys": { to: "/my-orders", role: "consumer" },
  "/messages": { to: "/about", role: "guest" },
  "/p/[slug]": { from: "/p/ruach-hasadeh", to: "/ruach-hasadeh", role: "guest" },
  "/producer/dashboard/followers": { to: "/producer/dashboard/insights", role: "producer" },
  // Opens only right after a practice order is sent; a plain visit goes back to the form (MEH-4882).
  "/producer/dashboard/orders/practice": { to: "/producer/dashboard/orders/preview", role: "producer" },
};

/** Opened by a test of its own in spec 12, as the owner of a business that is not approved yet. */
export const PREVIEW_PAGE = { route: "/producer/dashboard/preview", as: "state-pending-owner@example.com" };

export const NOT_SCANNED: Record<string, string> = {
  "/dev/components": "a developer catalogue that opens only under next dev; every built site answers 404",
};
