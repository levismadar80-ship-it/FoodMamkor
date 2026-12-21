// @ts-check
/**
 * Module:   nav-registry
 * Purpose:  MEH-1703 chunk 1 — one declaration per navigation item, covering
 *           the four nav surfaces (desktop pill, desktop avatar dropdown,
 *           mobile bottom pill, mobile account sheet). Today it is INERT: it
 *           has zero consumers and exists so the equivalence test can pin what
 *           the three shells render, before any of them is wired to it.
 * Touches:  nothing. Pure data — no hooks, no I/O, no JSX, no imports.
 * Does NOT: render anything, decide styling, own order, or gate anything at
 *           runtime. Icons, icon sizes, wrapper classes, active-state chrome
 *           and tab order stay in the shells (Header.jsx, BottomNav.jsx,
 *           AccountSheet.jsx) — those are the fields that genuinely differ.
 *           It also does NOT cover the brand logo (a brand affordance, not a
 *           nav item) or the Footer's link groups (out of MEH-1703's scope).
 * Related:  components/Header.jsx (surfaces `header` + `headerMenu`),
 *           components/BottomNav.jsx (`bottomNav`),
 *           components/AccountSheet.jsx (`accountSheet`),
 *           __tests__/NavRegistryParity.test.jsx (the equivalence proof),
 *           lib/category-registry.js (MEH-1453 — the consolidation precedent).
 * History:  MEH-1703 (creation, chunk 1 — registry only, no consumers).
 *
 * ─────────────────────────────────────────────────────────────────────────
 * SHAPE NOTE — consolidate, don't fuse (the MEH-1453 lesson, applied)
 *
 * Each item carries ONE identity (`id`, and `href` for links) and a
 * `surfaces` map holding a SEPARATE record per shell. The per-surface records
 * sit side by side; they are deliberately NOT collapsed into one canonical
 * `labelKey` + `audience` pair.
 *
 * That is not tidiness — fusing would change rendered output, which is the
 * one thing this ticket forbids:
 *
 *   1. The home item used `nav.explore` in the Header and `nav.discover` in
 *      the BottomNav (MEH-732, ADR-014): the same word in Hebrew, different
 *      words in /en. Since MEH-3080 the desktop header has no page links, so
 *      only the BottomNav key is left; the split is history, not a rule.
 *   2. `favorites` and `settings` were auth-gated in the desktop dropdown
 *      (they live inside UserMenu, which only mounts for a logged-in user)
 *      but UNGATED in the mobile sheet. MEH-2982 gated the sheet too, so both
 *      surfaces now say "auth"; `audience` stays per-surface because other
 *      items still differ.
 *
 * So `labelKey` and `audience` are per-surface. `href` is the shared field,
 * and it is the one this registry exists to make un-deletable in silence.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * ASYMMETRIES RECORDED, NOT FIXED. Several items below appear on one shell
 * and not its counterpart. Each is described exactly as it ships today and
 * carries a `note`. MEH-1703 chunk 1 changes no behaviour; closing any of
 * these gaps is a separate decision, not this module's business.
 */

/** The four nav surfaces, and which component owns each. */
export const NAV_SURFACES = Object.freeze({
  /** Desktop header. Since MEH-3080 (11/12) it carries no page links: logo, search, account. */
  header: "components/Header.jsx",
  /** Desktop avatar dropdown — Header.jsx:569-586 (mounts only when signed in). */
  headerMenu: "components/Header.jsx",
  /** Mobile bottom pill's destination tabs — BottomNav.jsx:142-146. */
  bottomNav: "components/BottomNav.jsx",
  /** Mobile account sheet rows — AccountSheet.jsx:129-225. */
  accountSheet: "components/AccountSheet.jsx",
});

/**
 * Which platform each surface belongs to. MEH-1703 chunk 4.
 *
 * This is the axis the ticket is actually about. `NAV_SURFACES` has four
 * entries, but they pair up: two shells render on desktop and two on mobile,
 * and the three incidents that motivated this registry were all a nav item
 * present on ONE platform and absent from the other.
 */
export const NAV_PLATFORMS = Object.freeze({
  header: "desktop",
  headerMenu: "desktop",
  bottomNav: "mobile",
  accountSheet: "mobile",
});

/**
 * The platforms an item actually appears on, derived from its `surfaces` map.
 * @returns {{desktop: boolean, mobile: boolean}}
 */
export function platformsForItem(item) {
  const on = { desktop: false, mobile: false };
  for (const surface of Object.keys(item.surfaces)) {
    const platform = NAV_PLATFORMS[surface];
    if (!platform) {
      throw new Error(`nav-registry: item "${item.id}" declares unknown surface "${surface}"`);
    }
    on[platform] = true;
  }
  return on;
}

/**
 * Audience predicates, as data. The shells evaluate the equivalent condition
 * inline today; these names describe it without prescribing how it is read.
 *
 * `all`      — rendered regardless of auth state
 * `guest`    — only when signed out
 * `auth`     — only when signed in (any role)
 * `producer` — only for role === "producer"
 * `admin`    — only for role === "admin"
 * `consumer` — signed-out OR signed-in with neither producer nor admin role
 *              (BottomNav.jsx:133 `showAddBusinessCta`, the MEH-669 gate)
 */
export const NAV_AUDIENCES = Object.freeze([
  "all",
  "guest",
  "auth",
  "producer",
  "admin",
  "consumer",
]);

/**
 * `link`    — renders an anchor to `href`
 * `control` — renders a button/toggle with no destination (search, language,
 *             logout, and the account tab that opens the sheet). These are in
 *             the registry because one of the three incidents that motivated
 *             MEH-1703 was a CONTROL going missing: the desktop language
 *             toggle, absent for five weeks (MEH-1698).
 */
export const NAV_KINDS = Object.freeze(["link", "control"]);

export const NAV_ITEMS = Object.freeze([
  {
    id: "home",
    kind: "link",
    href: "/",
    surfaces: {
      bottomNav: { labelKey: "nav.discover", audience: "all" },
    },
    only: "mobile",
    note:
      "Mobile only as a nav item since MEH-3080 (Sapir 11/12): the desktop " +
      "header dropped its link row, and the logo is the way home there. It had " +
      "a second key, nav.explore, on the header (MEH-732 / ADR-014).",
  },
  {
    id: "map",
    kind: "link",
    href: "/map",
    surfaces: {
      bottomNav: { labelKey: "nav.map", audience: "all" },
    },
    only: "mobile",
    note:
      "MEH-3080 (Sapir 11/12, header like Wolt and Yelp): the desktop header is logo, search and account only; on desktop this page is reached from the Footer and from the show-on-map button beside the business list.",
  },
  {
    id: "about",
    kind: "link",
    href: "/about",
    only: "mobile",
    note: "MEH-3080 (Sapir 11/12, header like Wolt and Yelp): the desktop header is logo, search and account only; on desktop this page is reached from the Footer.",
    surfaces: {
      // MEH-2965: on the pill «אודות» shares its slot with the hub entry
      // below and gives it up while that gate is open. The Header shows both.
      // `yieldsTo: <gate>` on a surface = "absent from this surface while
      // <gate> is open"; the shell resolves it, as it does `dataGate`, and
      // the cross-shell guard requires a `dataGate` item on the same surface
      // to take the slot. With supply, /about is reached from the Footer.
      bottomNav: { labelKey: "nav.about", audience: "all", yieldsTo: "listing-supply" },
    },
  },
  {
    id: "whatsOn",
    kind: "link",
    href: "/events",
    surfaces: {
      // MEH-2965: «אירועים», not «מה קורה» — as a lone tab label the latter
      // reads as a greeting (Sapir 12/11). An existing string; it names the
      // hub's first tab, and the other three types are in the same tab row.
      bottomNav: { labelKey: "nav.events", audience: "all" },
    },
    /**
     * Data-gated on top of its audience, and on a WIDER predicate than the
     * item it replaced: the link now names all four date-bound types, so it
     * appears when ANY of them has supply, not only experiences. Absent,
     * never disabled — the same shape as before.
     *
     * MEH-2859: this entry was `experiences` (`/experiences`,
     * `nav.experiences`, gate `experiences-supply`) until the hub grew from
     * two tabs to four. The destination moved to the hub itself, `/events`,
     * because that is where all four are now reachable from.
     *
     * MEH-2975: `href` here is the hub's DEFAULT. Both shells render the link
     * to the first hub route that has supply (lib/hub-landing.js), so a
     * visitor does not open an empty «אירועים» tab when the supply is in
     * another type.
     *
     * MEH-3125: narrowed again, to events + experiences. Group buys and
     * rescue bags moved to the `opportunities` item below, with their own
     * gate; `listing-supply` now means "events or experiences have supply".
     */
    dataGate: "listing-supply",
    only: "mobile",
    note:
      "Mobile only since MEH-3080 (Sapir 11/12): the desktop header dropped " +
      "its link row; on desktop the hub is reached from the Footer. " +
      "Both platforms MEH-2965 to MEH-3080. On the pill it takes the third slot from " +
      "the about item (which declares `yieldsTo` on its bottomNav surface) while the " +
      "gate is open, so the pill stays at four tabs. The Footer still links " +
      "/experiences separately and is untouched.",
  },
  {
    // MEH-3125 (Sapir 14/11): group buys + rescue bags get their own entry,
    // apart from events. Same shape as whatsOn: data-gated (absent, never
    // disabled) on its OWN group's supply, and both shells render it to the
    // first route of the group that has supply (lib/hub-landing.js).
    id: "opportunities",
    kind: "link",
    href: "/group-buys",
    surfaces: {
      bottomNav: { labelKey: "nav.opportunities", audience: "all" },
    },
    dataGate: "opportunity-supply",
    only: "mobile",
    note:
      "Mobile only since MEH-3080 (Sapir 11/12): the desktop header dropped " +
      "its link row; on desktop these pages are reached from the Footer. On the pill it is a fifth tab (Apple/Material cap), " +
      "present only while a group buy is open or rescue bags are on today; the " +
      "about item does not yield to it, only to whatsOn.",
  },
  {
    // MEH-4069 follow-up (Sapir 14/12): «העגלות שלי», the carts saved in this
    // browser (components/HeaderCartLink.jsx). Drawn on every page at both
    // widths, so it is never a control that arrives after the first frame
    // (rule 44); only its count badge waits for the browser.
    id: "cart",
    kind: "link",
    href: "/cart",
    surfaces: {
      header: { labelKey: "nav.cart_aria", audience: "all" },
    },
    only: "desktop",
    note:
      "Desktop only in the nav sense, like search: the Header owns the cart " +
      "link at BOTH widths (one mount: last in the phone row, first in the " +
      "desktop action cluster), and no mobile shell renders one of its own. " +
      "Not on the pill, which is at its five-tab cap.",
  },
  {
    id: "search",
    kind: "control",
    surfaces: {
      // Rendered twice inside Header — a desktop button (Header.jsx:406-412)
      // and a mobile-only circle (Header.jsx:458-464). One item, one surface:
      // the Header owns search at both widths, and no mobile shell duplicates
      // it. The two mounts differ only in wrapper classes, which stay local.
      header: { labelKey: "home.search.sr_label", audience: "all", mounts: 2 },
    },
    only: "desktop",
    note:
      "Desktop only in the nav sense: the Header owns search at BOTH widths " +
      "(its mobile mount is still Header.jsx), and no mobile shell renders a " +
      "search affordance of its own.",
  },
  {
    id: "language",
    kind: "control",
    surfaces: {
      // MEH-4315 (Sapir 04/12): on desktop the switch is a row of the avatar
      // menu, like the phone sheet's row — it left the header pill. A
      // signed-out desktop visitor switches from the footer link.
      headerMenu: { labelKey: null, audience: "auth", variant: "bare" },
      accountSheet: { labelKey: null, audience: "all", variant: "bare" },
    },
    note:
      "The MEH-1698 incident: removed from the Header in b7919b39 (21/06) and " +
      "missing for five weeks, leaving /en a one-way door on desktop. " +
      "MEH-4315 moved it from the pill into the desktop account menu; the " +
      "signed-out desktop switch is the footer link. " +
      "LanguageToggle supplies its own aria-label, so there is no labelKey here.",
  },
  {
    id: "login",
    kind: "link",
    href: "/login",
    surfaces: {
      header: { labelKey: "nav.login", audience: "guest", suppressOnRoute: ["/login"] },
      accountSheet: { labelKey: "nav.login", audience: "guest" },
    },
  },
  {
    id: "registerProducer",
    kind: "link",
    href: "/register/producer",
    surfaces: {
      accountSheet: { labelKey: "account.sheet.biz_cta", signedInLabelKey: "account.sheet.add_business", audience: "consumer" },
    },
    only: "mobile",
    note:
      "Mobile only. MEH-907 removed the Header's add-business CTA on purpose; " +
      "the supply-side entry lives on the homepage CTA, the Footer and here.",
  },
  {
    id: "favorites",
    kind: "link",
    href: "/favorites",
    surfaces: {
      headerMenu: { labelKey: "nav.favorites", audience: "auth" },
      accountSheet: { labelKey: "nav.favorites", audience: "auth" },
    },
    note:
      "Signed-in only on both surfaces. MEH-2982 (Sapir, 12/11) closed the " +
      "asymmetry MEH-1703 recorded: the sheet showed this row to guests, and " +
      "a guest tap only bounced her to /login with no explanation. A guest " +
      "still reaches saving through the heart, which opens LoginPromptModal.",
  },
  {
    id: "myOrders",
    kind: "link",
    href: "/my-orders",
    surfaces: {
      // MEH-3691 (04/12): an account with a business reads «הקניות שלי», so
      // the row is not taken for the business's incoming orders (Etsy's
      // «Purchases» beside the shop's «Orders»). labelKeyFor picks it.
      headerMenu: { labelKey: "my_orders.title", businessLabelKey: "my_orders.title_business", audience: "auth" },
      accountSheet: { labelKey: "my_orders.title", businessLabelKey: "my_orders.title_business", audience: "auth" },
    },
    /** MEH-3698: only for someone with an order, a group buy or a bag (lib/use-my-orders-nav-gate.js). */
    dataGate: "orders-on",
    note:
      "Signed-in only, like `favorites`. MEH-3698: one list for product " +
      "orders, group buys and surprise bags (it replaced `myGroupBuys`), " +
      "shown only to someone who has at least one — one request, " +
      "GET /users/me/orders/any. Airbnb (Trips), Wolt and Too Good To Go " +
      "keep one order history in the account menu the same way.",
  },
  {
    id: "settings",
    kind: "link",
    href: "/settings",
    surfaces: {
      headerMenu: { labelKey: "account.menu.settings", audience: "auth" },
      accountSheet: { labelKey: "account.menu.settings", audience: "auth" },
    },
    note: "Signed-in only on both surfaces, like `favorites` above (MEH-2982).",
  },
  {
    id: "staffOrders",
    kind: "link",
    href: "/producer/dashboard/orders",
    surfaces: {
      headerMenu: { labelKey: "account.menu.staff_orders", audience: "auth" },
      accountSheet: { labelKey: "account.menu.staff_orders", audience: "auth" },
    },
    /** MEH-3526: only for order staff of a business (`/auth/me` staff_of). */
    dataGate: "staff-of",
    note:
      "MEH-3526: someone a business invited to handle its orders is not a " +
      "producer, so `producerDashboard` (audience producer) never shows. This " +
      "row is their way back to the one screen they have.",
  },
  {
    id: "producerDashboard",
    kind: "link",
    href: "/producer/dashboard",
    surfaces: {
      headerMenu: { labelKey: "account.menu.dashboard", audience: "producer" },
      accountSheet: {
        labelKey: "account.menu.dashboard",
        pendingBusinessLabelKey: "account.sheet.join_status",
        approvedBusinessLabelKey: "sweep_tail.event_new.crumb_dashboard",
        audience: "producer",
      },
    },
  },
  {
    id: "producerPublicPage",
    kind: "link",
    // The only dynamic destination: `/producer/${user.producer_id}`
    // (Header.jsx:574). Held as a template because the registry is static data.
    // MEH-4503: Header.jsx also drops it for an organizer, whose page is
    // /organizers/<slug> (/producer/<id> is a 404 for her).
    href: "/producer/:producerId",
    surfaces: {
      // MEH-2882 (8): «צפייה בדף», the same name the dashboard tab bar uses
      // (was «הפרופיל שלי»; approved by Sapir 10/11). Its own key under
      // `account`, not dashboard.producer.nav.view_page: the header renders on
      // every page and `dashboard` ships only to dashboard routes
      // (lib/client-messages.js ROUTE_SCOPED_NAMESPACES).
      headerMenu: { labelKey: "account.menu.view_page", audience: "producer" },
    },
    /** Dropped entirely when the producer has no linked id (Header.jsx:573-575). */
    dataGate: "producer-id-present",
    only: "desktop",
    note: "Desktop only — the mobile sheet has no public-page row (MEH-1226 / MEH-1228).",
  },
  {
    id: "admin",
    kind: "link",
    href: "/admin",
    surfaces: {
      headerMenu: { labelKey: "account.menu.admin", audience: "admin" },
      accountSheet: { labelKey: "account.menu.admin", audience: "admin" },
    },
    note:
      "Decision: A-narrow (MEH-2070). Present on BOTH shells. This entry used " +
      "to carry `only: \"desktop\"` and a note declaring itself the one flag " +
      "that marked a KNOWN GAP rather than a design — an admin had no route " +
      "into /admin from a phone at all. That gap is now closed: manual " +
      "approval is a LOCK and a solo operator has to be able to clear the " +
      "queue from a phone, so the approvals surface is responsive and the " +
      "rest of /admin carries a desktop-only banner instead of being " +
      "unreachable. The banner lives in admin/AdminLayoutClient.jsx, not here — this " +
      "registry owns entry points, not what a screen does once you arrive.",
  },
  {
    id: "account",
    kind: "control",
    surfaces: {
      // The bottom pill's fourth tab. Not a route — it toggles AccountSheet
      // (BottomNav.jsx:410-452). Its label is the user's first name when
      // signed in, and nav.account for guests (BottomNav.jsx:449).
      bottomNav: { labelKey: "nav.account", audience: "all" },
    },
    only: "mobile",
    note:
      "Mobile only, and correctly so: it is the sheet's toggle, and desktop " +
      "has no sheet — the avatar dropdown (headerMenu) plays that role there. " +
      "A counterpart would be a second desktop menu, not a missing item.",
  },
  {
    id: "logout",
    kind: "control",
    surfaces: {
      headerMenu: { labelKey: "account.menu.logout", audience: "auth" },
      accountSheet: { labelKey: "account.menu.logout", audience: "auth" },
    },
  },
]);

/**
 * Items a surface declares for a given audience state.
 *
 * Pure lookup over the data above — no rendering opinion. `dataGate` items are
 * INCLUDED: the gate is a runtime supply/ownership question this module cannot
 * answer, so callers (today: only the parity test) decide.
 *
 * @param {string} surface one of the NAV_SURFACES keys
 * @param {{ signedIn?: boolean, role?: string|null }} [state]
 * @returns {Array<{item: object, surface: object}>} in declaration order
 */
export function itemsForSurface(surface, state = {}) {
  // An unknown surface would otherwise filter to `[]`, and `[]` is also the
  // honest answer for a surface that legitimately declares no items — so a
  // typo ("headerMEnu") would make every downstream comparison empty-vs-empty
  // and green. That is the one failure this module must not have, because its
  // future callers (chunks 2-4) pass these strings by hand.
  // Same reasoning as the `matches()` default below; the caller's argument was
  // simply left unguarded. Caught by the CI reviewer on PR #2853.
  if (!Object.hasOwn(NAV_SURFACES, surface)) {
    throw new Error(`nav-registry: unknown surface "${surface}"`);
  }

  const { signedIn = false, role = null } = state;
  const matches = (audience) => {
    switch (audience) {
      case "all":
        return true;
      case "guest":
        return !signedIn;
      case "auth":
        return signedIn;
      case "producer":
        return signedIn && role === "producer";
      case "admin":
        return signedIn && role === "admin";
      case "consumer":
        return role !== "producer" && role !== "admin";
      default:
        // An unknown audience is a typo in the data, not a "no". Fail loudly
        // rather than silently dropping the item from every surface.
        throw new Error(`nav-registry: unknown audience "${audience}"`);
    }
  };

  return NAV_ITEMS.filter((item) => item.surfaces[surface])
    .filter((item) => matches(item.surfaces[surface].audience))
    .map((item) => ({ item, surface: item.surfaces[surface] }));
}

/**
 * MEH-3691 (04/12): the label a surface shows this person. An account that
 * owns a business gets `businessLabelKey` where the item has one.
 *
 * @param {{ labelKey: string, businessLabelKey?: string, signedInLabelKey?: string, pendingBusinessLabelKey?: string, approvedBusinessLabelKey?: string }} surface
 * @param {{ producer_id?: string|null, producer_status?: string|null, producer_kind?: string|null } | null | undefined} user
 * @returns {string}
 */
export function labelKeyFor(surface, user) {
  if (user?.producer_id && user.producer_kind !== "organizer") {
    if (user.producer_status === "pending" && surface.pendingBusinessLabelKey) return surface.pendingBusinessLabelKey;
    if (user.producer_status === "approved" && surface.approvedBusinessLabelKey) return surface.approvedBusinessLabelKey;
  }
  if (user?.producer_id && surface.businessLabelKey) return surface.businessLabelKey;
  if (user && surface.signedInLabelKey) return surface.signedInLabelKey;
  return surface.labelKey;
}
