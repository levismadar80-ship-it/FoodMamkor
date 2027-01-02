// @ts-check
"use client";

/**
 * Module:   producer/dashboard/DashboardLayoutClient
 * Purpose:  Shared shell for the producer dashboard hub (MEH-964 Phase 1).
 *           Hosts the ONE UX auth gate for the whole /producer/dashboard/*
 *           subtree + the persistent tab nav (Overview / Edit / Insights /
 *           Tools). Partial rendering keeps the tab bar mounted across tab
 *           switches.
 * Touches:  no API/DB — reads auth state from useAuth() context only.
 * Does NOT: own real auth enforcement — that stays on the API
 *           (require_producer). This gate is UX-level only; child pages keep
 *           their own role guards until Phase 2. Does not render any
 *           dashboard content — that is each tab's page.js.
 * Related:  app/[locale]/producer/dashboard/page.js (Overview index);
 *           edit/page.js (Edit); insights/page.js (Insights);
 *           tools/page.js (Tools).
 * History:  MEH-964 (creation, chunk 1A); MEH-964 1B (Insights tab added);
 *           MEH-3526 (order staff: the «הזמנות» tab alone, every other path
 *           sent to it — the server refuses them anyway, order_access.py);
 *           MEH-4201 (staff may also open the day sheet, orders/day).
 *
 * RTL: logical properties only (.claude/rules/rtl.md). Phosphor glyphs only.
 */

import { useEffect } from "react";
import { createPortal } from "react-dom";
// MEH-1165 item 6 (MEH-1157 residual): useRouter comes from the locale-aware
// wrapper too — the boot-401 push("/login") was dropping an /en session onto
// the default-locale page (same fix as edit/page.js:37).
import { usePathname, Link, useRouter } from "@/i18n/navigation";
import { NextIntlClientProvider, useTranslations, useLocale, useMessages } from "next-intl";
import { useSlowLoading } from "@/lib/slow-loading";
import useHeightVar from "@/lib/use-height-var";
import { useDashboardTitle } from "@/lib/use-dashboard-title";
import {
  SquaresFour,
  PencilSimple,
  ChartLine,
  Wrench,
  Storefront,
  CalendarBlank,
  Basket,
} from "@phosphor-icons/react";
import { isOwnerDashboardRoute } from "@/lib/bottom-nav-routes";
import { useMarkedPath } from "@/lib/use-marked-path";
import { useOrdersTab } from "@/lib/use-orders-tab";
import { useAuth } from "@/lib/auth-context";
import { loginLinkFor } from "@/lib/safe-redirect";
import EmptyState from "@/components/ui/EmptyState";
import { surfaceLook } from "@/components/ui/surface-look";
import CountBadge from "@/components/ui/CountBadge";
import AuthUnreachableState from "@/components/AuthUnreachableState";
import { SkeletonBlock, SkeletonDashboardShape } from "@/components/Skeleton";
import { useEntryPlaceholderShown } from "@/lib/use-placeholder-shown";
import { useNewTools } from "@/hooks/useWhatsNew";
import { dashboardTabForHref } from "@/lib/business-features";
import OwnerAssistant from "@/components/owner-assistant/OwnerAssistant";
import { localePrefix } from "@/i18n/languages";
import DashboardSearch from "@/components/producer/DashboardSearch";
import ViewShopLink from "@/components/producer/ViewShopLink";
import { HEADER_TABS_SLOT, ONE_BAR } from "@/lib/owner-bar";
import { useMediaQuery } from "@/lib/use-client-store";
import { useMobileDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";

// Tab order is the source of truth for the persistent nav (locked design
// order: Overview / Edit / Insights / Tools). `exact` marks the index route
// so /producer/dashboard doesn't light up every child tab.
const TABS = [
  { key: "overview", href: "/producer/dashboard", Icon: SquaresFour, exact: true },
  { key: "edit", href: "/producer/dashboard/edit", Icon: PencilSimple },
  { key: "insights", href: "/producer/dashboard/insights", Icon: ChartLine },
  // MEH-2728: the screens opened from «כלים» keep it lit, so the owner can see
  // where she is (they all link back to /tools). Not for an organizer — there
  // /events IS a tab of its own (ORGANIZER_TABS below).
  {
    key: "tools",
    href: "/producer/dashboard/tools",
    Icon: Wrench,
    also: [
      "/producer/dashboard/events",
      "/producer/dashboard/experiences",
      "/producer/dashboard/group-buys",
      "/producer/dashboard/recipes",
      "/producer/dashboard/rescue",
      "/producer/dashboard/reviews", // MEH-3107
      "/producer/dashboard/google-profile", // MEH-3641
      "/producer/dashboard/share", // MEH-3749
      "/producer/dashboard/qr-card", // opened from «שיתוף»
      "/producer/dashboard/offer", // MEH-3785
      "/producer/dashboard/punch-card",
    ],
  },
];

// MEH-2460: an organizer (kind='organizer', ADR-036) sells nothing — no
// insights over a catalog, no seller tools. Profile + its events only. The
// events tab label is the organizer dashboard heading approved on MEH-2458.
const ORGANIZER_TABS = [
  { key: "overview", href: "/producer/dashboard", Icon: SquaresFour, exact: true },
  { key: "edit", href: "/producer/dashboard/edit", Icon: PencilSimple },
  { key: "organizer_events", href: "/producer/dashboard/events", Icon: CalendarBlank },
];

/** Is this tab lit for this path? (`exact` = index route; `also` = screens opened from it.) */
function tabIsActive(tab, pathname) {
  return tab.exact
    ? pathname === tab.href
    : [tab.href, ...(tab.also ?? [])].some((p) => pathname.startsWith(p));
}

// MEH-3316: «הזמנות», second, only while the server has on-site ordering
// (its settings route answers 404 otherwise). Placement approved 14/11.
const ORDERS_TAB = { key: "orders", href: "/producer/dashboard/orders", Icon: Basket };
// MEH-4201: the day sheet, linked from «מה להכין», is part of their screen.
const STAFF_PATHS = [ORDERS_TAB.href, "/producer/dashboard/orders/day"];

/** MEH-3526: order staff of a business (`/auth/me` staff_of), not its owner. */
function isOrderStaff(user) {
  return !!user && user.role !== "producer" && !!user.staff_of;
}

/**
 * MEH-3902: the dashboard assistant — the owner only (staff see one screen,
 * and the route is require_producer). On a phone and from xl it draws itself
 * in the site header.
 */
function assistantOf(user) {
  if (user.role !== "producer" || !user.producer_id) return null;
  return <OwnerAssistant className={user.producer_kind === "organizer" ? "sm:ms-auto" : ""} />;
}

/** An owner who sells: an organizer does not (MEH-2460). */
function sellsHere(user) {
  return user?.role === "producer" && user.producer_kind !== "organizer";
}

/** The tab set for this owner. `/auth/me` carries producer_kind (MEH-2460). */
function tabsFor(user, withOrders = false) {
  if (isOrderStaff(user)) return [ORDERS_TAB];
  if (user?.producer_kind === "organizer") return ORGANIZER_TABS;
  return withOrders ? [TABS[0], ORDERS_TAB, ...TABS.slice(1)] : TABS;
}

// MEH-4467: with the text enlarged (from about 135% on a phone) the tabs take a
// second line instead of leaving the screen. Measured in rem, so at the normal
// size the row never wraps, whatever its words.
const WRAPS_AT_BIG_TEXT = "[@container_dashboard-tabs_(max-width:17rem)]:flex-wrap [@container_dashboard-tabs_(max-width:17rem)]:[&>*]:!min-w-fit";

/**
 * MEH-1638: what renders while useAuth() is still resolving /auth/me.
 *
 * Before this, the layout returned `null` for the whole authLoading window,
 * so entering ANY dashboard route showed nothing at all — measured at ~780-870ms
 * of empty body on a 700ms /auth/me round trip (MEH-1632 Phase 0, three routes).
 * The chrome below is a shape-only stand-in: same sticky nav geometry, same
 * container widths, so the real chrome swaps in without a layout jump.
 *
 * No visible text by design — copy that appears for <1s and vanishes reads as
 * a flash of its own. The sr-only label is the a11y counterpart and follows the
 * MEH-876 precedent in app/[locale]/loading.js:6-14 (reuses the existing
 * `a11y.loading` key — no new copy).
 */
function DashboardChromeSkeleton({ label }) {
  const ref = useSlowLoading(); // MEH-4316
  return (
    <div
      ref={ref}
      data-testid="dashboard-chrome-skeleton"
      data-route-loader=""
      className="bg-background"
      role="status"
      aria-busy="true"
    >
      <span className="sr-only">{label}</span>
      {/* Mirrors the real <nav> below: same sticky/solid/border and the same
          max-w-5xl px-4 container, so the tab row does not shift on swap. */}
      <div data-top-bar="always" data-solid-under-header="" className="xl:hidden [container:dashboard-tabs/inline-size] sticky top-[calc(var(--chrome-top,82px)-max(0px,(1rem-20px)*999))] z-10 bg-background border-b border-border">
        <div className={`max-w-5xl mx-auto px-2 sm:px-4 flex gap-1 ${WRAPS_AT_BIG_TEXT}`}>
          {TABS.map((tab) => (
            <div key={tab.key} className="flex-1 sm:flex-none flex justify-center sm:px-1 md:px-2.5 lg:px-4 pt-2 pb-2.5 sm:pt-3 sm:pb-3.5">
              {/* On a phone the real tab is an icon over a word: a taller row. */}
              <SkeletonBlock as="div" className="h-[42px] sm:h-5 w-12 sm:w-20 rounded-sm" />
            </div>
          ))}
        </div>
      </div>
      <SkeletonDashboardShape />
    </div>
  );
}

const MAX_BADGE = 9;

/** The tab's icon; «הזמנות» carries the waiting count (MEH-3316). */
function TabIcon({ tab, active, count }) {
  const tAttention = useTranslations("dashboard.producer.attention");
  return (
    <span className="relative inline-flex">
      <tab.Icon size={18} weight={active ? "fill" : "regular"} aria-hidden="true" />
      {count > 0 && (
        <CountBadge data-testid="dashboard-orders-count" className="absolute -top-2 -start-3">
          <span aria-hidden="true">{count > MAX_BADGE ? `${MAX_BADGE}+` : count}</span>
          <span className="sr-only">{tAttention("orders", { count })}</span>
        </CountBadge>
      )}
    </span>
  );
}

// One look for every name in the row, the view link included: Sapir 26/12, it
// kept its own width and spacing and stood out from the tabs beside it.
const ROW_ITEM = "inline-flex flex-auto sm:flex-none min-w-0 min-[360px]:min-w-11 flex-col sm:flex-row whitespace-nowrap items-center justify-center gap-0.5 sm:gap-1 md:gap-1.5 lg:gap-2 sm:px-1 md:px-2.5 lg:px-4 py-2 sm:py-3 text-compact max-[359px]:text-2xs sm:text-sm font-medium border-b-2 transition-colors focus-ring";
const ROW_ITEM_QUIET = "border-transparent text-fg-muted hover:text-text";
// From xl the tabs are in the site header itself, beside the logo (Sapir
// 02/01/2027, as Airbnb's host bar): a filled shape for the open one, no line.
const BAR_ITEM = "inline-flex min-h-touch items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-base transition-colors duration-fast ease-quart focus-ring";
const BAR_ITEM_ON = "bg-green-50 font-semibold text-primary";
const BAR_ITEM_QUIET = "text-text hover:text-primary";

export default function ProducerDashboardLayout({ children }) {
  const t = useTranslations("dashboard.producer.nav");
  const tDenied = useTranslations("errors.access_denied.producer");
  const tHome = useTranslations("errors.not_found");
  const tA11y = useTranslations("a11y");
  const tNewTool = useTranslations("dashboard.producer.new_tool");
  // MEH-3200 part 2: a dot on «כלים» while a tool from a recent release is new.
  const newTools = useNewTools();
  const router = useRouter();
  const pathname = usePathname();
  const navRef = useHeightVar("--dash-nav-h");
  const oneBar = useMediaQuery(ONE_BAR) === true;
  const markedPath = useMarkedPath(pathname, isOwnerDashboardRoute);
  const { user, loading: authLoading, authUnreachable } = useAuth();
  // MEH-3191: each screen gets its own <title> — the active tab's label.
  const locale = useLocale();
  const staff = isOrderStaff(user);
  const orders = useOrdersTab({
    enabled: staff || (sellsHere(user) && !!user?.producer_id),
    refreshKey: pathname,
    staff,
  });
  const titleTab = tabsFor(user, orders.visible).find((tab) => tabIsActive(tab, pathname));
  // MEH-4467: a screen opened from a tab is named by its own heading.
  useDashboardTitle(titleTab ? t(titleTab.key) : null, locale, pathname, orders.pending, titleTab?.href !== pathname);

  // MEH-4467: the header's search looks for tools and guides on every owner
  // page. Order staff and organizers have no tools to find, so theirs stays
  // the site search. The header holds only the root messages, so the panel
  // carries the dashboard's.
  const messages = useMessages();
  const tSearch = useTranslations("search.offer_scope");
  useMobileDiscoveryToolbar({
    route: pathname,
    enabled: sellsHere(user),
    searchLabel: tSearch("owner_label"),
    scopedSearch: ({ close, searchSite }) => (
      <NextIntlClientProvider locale={locale} messages={messages}>
        <DashboardSearch label={tSearch("owner_label")} canAsk={Boolean(user?.producer_id)} ordersTab={orders.visible} close={close} searchSite={searchSite} />
      </NextIntlClientProvider>
    ),
  });

  // MEH-1599: 401 and 403 are DIFFERENT outcomes and must not share a branch.
  //   - unauthenticated (401) → /login, now carrying ?redirect= so she lands
  //     back on the page she asked for instead of the homepage.
  //   - authenticated, wrong role (403) → NO redirect. The denied state below
  //     renders in place.
  // The old bare push("/login") collapsed both into the redirect: an
  // authenticated consumer hit LoginClient.jsx:89-91, which replace()s an
  // already-authenticated visitor to redirectTo (default "/"), so she landed
  // silently on the homepage with no explanation. `pathname` comes from
  // @/i18n/navigation, so it is locale-STRIPPED ("/producer/dashboard/edit")
  // and LoginClient re-adds the locale on the way back.
  // MEH-3172: a stored token whose /auth/me never answered is not "signed
  // out" — it renders a retry below instead of the /login push.
  const isUnreachable = !authLoading && !user && authUnreachable;
  const isUnauthenticated = !authLoading && !user && !authUnreachable;
  const isDenied = !authLoading && !!user && user.role !== "producer" && !staff;
  const takesOver = useEntryPlaceholderShown(authLoading, pathname);
  // MEH-3526: staff have one screen; any other dashboard path goes there.
  const staffElsewhere = staff && !STAFF_PATHS.includes(pathname);

  // The single UX gate for the whole dashboard subtree. Real auth is enforced
  // server-side (require_producer); this only keeps non-producers off the UI.
  useEffect(() => {
    if (!isUnauthenticated) return;
    // MEH-4121 follow-up: LoginClient pushes the target with a router that
    // adds no locale, so an /en owner (a link from an English guide) needs the
    // prefix in the value or she comes back to the Hebrew dashboard.
    // The query and #anchor ride along too: a guide links to a card of the
    // edit page (#products), and she should land on that card, not the hub.
    const { search, hash } = window.location;
    router.push(loginLinkFor(pathname + search + hash, localePrefix(locale)));
  }, [isUnauthenticated, pathname, router, locale]);
  useEffect(() => {
    if (staffElsewhere) router.replace(ORDERS_TAB.href);
  }, [staffElsewhere, router]);

  // MEH-1638: these two were one branch returning null. They are different
  // states and must not share it.
  //   - authLoading → the answer is not back yet; show the chrome's shape.
  //   - isUnauthenticated → the effect above is already redirecting to /login;
  //     rendering anything here would flash behind that redirect. Returning
  //     null is deliberate and UNCHANGED.
  if (authLoading) return <DashboardChromeSkeleton label={tA11y("loading")} />;
  if (isUnreachable) return <AuthUnreachableState />;
  if (isUnauthenticated || staffElsewhere) return null;

  // 403 — in-app denied state with a route forward, not a browser redirect.
  // The subtree's child pages carry their own duplicate role guards, but this
  // returns before `children` mounts, so exactly ONE denied state can render.
  if (isDenied) {
    return (
      <div data-testid="access-denied" className="max-w-3xl mx-auto px-4">
        <EmptyState
          icon={Storefront}
          title={tDenied("heading")}
          description={tDenied("message")}
          ctaLabel={tDenied("cta")}
          ctaHref="/register/producer"
          secondaryLabel={tHome("home")}
          secondaryHref="/"
        />
      </div>
    );
  }

  const tabs = tabsFor(user, orders.visible);
  const isOrganizer = user.producer_kind === "organizer";
  // MEH-3723: the dot goes on the tab that holds the new tool (registry
  // `dashboard.home`), not always «כלים». An organizer's tools are none of them.
  const newToolTabs = new Set(isOrganizer ? [] : [...newTools].map(dashboardTabForHref));

  /** @param {string} item @param {string} on @param {string} quiet */
  const tabLinks = (item, on, quiet) => tabs.map((tab) => (
    <Link
      key={tab.key}
      href={tab.href}
      aria-current={tabIsActive(tab, pathname) ? "page" : undefined}
      data-testid={`dashboard-tab-${tab.key}`}
      // Marked from the tap on; `aria-current` waits for the page itself.
      className={`${item} ${tabIsActive(tab, markedPath) ? on : quiet}`}
    >
      <TabIcon tab={tab} active={tabIsActive(tab, markedPath)} count={tab.key === "orders" ? orders.pending : 0} />
      <span className="inline-flex items-center gap-1">
        {t(tab.key)}
        {newToolTabs.has(tab.key) && (
          <span data-testid="new-tool-dot" className={`${surfaceLook("solid", "round")} w-2 h-2 inline-block shrink-0`}>
            <span className="sr-only">{" "}{tNewTool("dot")}</span>
          </span>
        )}
      </span>
    </Link>
  ));
  const assistant = assistantOf(user);
  const slot = oneBar ? document.getElementById(HEADER_TABS_SLOT) : null;

  return (
    // loader-instant: on the page she entered by, the page's own placeholder
    // takes over from DashboardChromeSkeleton, if she saw it.
    <div className={takesOver ? "loader-instant" : undefined}>
      {/* MEH-4467: one tab is no choice (order staff), so there is no row. */}
      {slot && tabs.length > 1 && createPortal(
        <nav aria-label={t("aria")} className="ms-5 flex flex-wrap items-center gap-0.5">{tabLinks(BAR_ITEM, BAR_ITEM_ON, BAR_ITEM_QUIET)}</nav>,
        slot,
      )}
      {slot && assistant}
      {!slot && tabs.length > 1 && (
      <nav
        ref={navRef}
        aria-label={t("aria")}
        // MEH-2728: stick BELOW the site's sticky header. At top-0 the header
        // (z-[1050]) covered the whole bar once the page scrolled, so on a
        // phone the tabs simply vanished. --chrome-top is the header's live
        // height, published by Header.jsx (MEH-1202); /admin's strip already
        // sticks to it (AdminLayoutClient.jsx). MEH-4161: solid, no blur
        // (WebKit bug 298709 — a blur in sticky chrome glitches on iPhone).
        data-top-bar="always"
        data-solid-under-header=""
        className="xl:hidden [container:dashboard-tabs/inline-size] sticky top-[calc(var(--chrome-top,82px)-max(0px,(1rem-20px)*999))] z-10 bg-background border-b border-border"
      >
        {/* MEH-2429: at 375 the old scrolling row (MEH-964 1B) clipped the 4th
            tab and pushed "צפייה בדף" fully off-screen — measured on staging
            27/10. Below sm the tabs share the width by the length of their names, icon
            stacked over the label, so all four + the view link fit without
            horizontal scroll. sm+ keeps the original inline row. */}
        <div className={`max-w-5xl mx-auto px-2 sm:px-4 flex gap-1 ${WRAPS_AT_BIG_TEXT}`}>
          {tabLinks(ROW_ITEM, "border-primary text-primary", ROW_ITEM_QUIET)}
          {/* MEH-1357: persistent "צפייה בדף" (GBP "See your profile") — replaces
              the removed tools-page הצגת-העסק card. NOT a tab (no active border):
              a quiet inline-end link. Targets the UUID route /producer/{id}, not
              /p/{slug}: the owner-exception (producers.py:265-271) lets the owner
              view her OWN page while pending, whereas the slug route
              (producers.py:210-226) is approved-only and would 404 pre-approval.
              MEH-1632: that reasoning is sound and this URL was always correct —
              but between MEH-1398 and MEH-1632 it did NOT hold for the rendered
              page. The edge existence-check added by MEH-1398 called the same
              endpoint ANONYMOUSLY, so the owner-exception never applied and this
              link hard-404'd for every pending business. The check no longer
              covers /producer/{id} (middleware.js) and the owner-exception is
              once again what decides. Do not "fix" this href — the edge was the
              bug, not the URL. */}
          {/* MEH-2460: hidden for an organizer — /producer/{id} is a business
              page. Its public page is /organizers/{slug} (MEH-2461), reached
              from the overview's view-public link once a slug exists. */}
          {/* MEH-2916 (pilot A4): while the business is unapproved, /producer/{id}
              is a real 404 for this link's own SSR fetch — which sends the
              owner to «בית העסק הזה לא נמצא» on her own page. The 404 stays
              (Sapir, 11/11); the link goes to the dashboard preview instead,
              which fetches with her token on the client. `producer_status`
              already rides /auth/me (schemas.py, MEH-206), so this costs no
              extra request. */}
          {/* MEH-3745: below sm the label sits under the icon like the tabs
              beside it (MEH-2429 had dropped it; a bare eye was not read as
              "my page"). sm+ keeps the inline row. From xl the link is beside
              the home's title instead (page.js). */}
          <ViewShopLink user={user} className={`${ROW_ITEM} ${ROW_ITEM_QUIET} sm:ms-auto`} />
          {assistant}
        </div>
      </nav>
      )}
      {children}
    </div>
  );
}
