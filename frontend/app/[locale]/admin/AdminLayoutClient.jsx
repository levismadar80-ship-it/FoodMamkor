// @ts-check
"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
// MEH-731: locale-stripping usePathname so isActive() matches the
// non-prefixed NAV_HREFS ("/admin", …) under next-intl [locale] routing.
// next/navigation's usePathname keeps the "/he" / "/en" prefix, so no
// sidebar tab ever highlighted. useRouter stays on next/navigation —
// only the path-comparison was buggy (router.push redirect unchanged).
import { usePathname } from "@/i18n/navigation";
import { Link } from "@/i18n/navigation";
import {
  CaretDown,
  ChatsCircle,
  ClockCounterClockwise,
  EnvelopeSimple,
  Gauge,
  Question,
  Storefront,
  Users,
  Note,
  TextAa,
  ChartLineUp,
  Receipt,
  GearSix,
  InstagramLogo,
  Star,
  Megaphone,
  Lock,
  SignOut,
  List,
  X,
} from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import { useDashboardTitle } from "@/lib/use-dashboard-title";
import { useAuth } from "@/lib/auth-context";
import { publicHome } from "@/lib/admin-host";
import EmptyState from "@/components/ui/EmptyState";
import AuthUnreachableState from "@/components/AuthUnreachableState";
import { AdminDashboardProvider, useAdminDashboard } from "./dashboard-data";
import { QUEUES, queueCount, visibleQueues } from "./queues";
import BrandLoader from "@/components/BrandLoader";
import { useEntryPlaceholderShown } from "@/lib/use-placeholder-shown";
import BackLink from "@/components/ui/BackLink";
import Pressable from "@/components/ui/Pressable";
import Dialog from "@/components/ui/Dialog";

// MEH-3818: the longest the phone strip waits for the counts before it shows
// its tabs anyway (the same 2.5 s cap as the settings page).
const COUNTS_WAIT_MS = 2500;

/**
 * Admin layout (docs/archive/ALL_PAGES_DESIGN.md עמוד 6).
 *
 * Light sidebar (bg-surface-card) + cream content area, in the site's own
 * palette like the owner dashboard's nav. MEH-4318 (Sapir 04/12) retired the
 * dark-green sidebar, the last dark chrome on the site: the «ניהול» brand at
 * the top of the sidebar already says which mode this is.
 */

// MEH-1016 grouped the flat 15-item nav into 5 labeled sections. MEH-2359
// (Sapir, 26/10: "the admin's job before launch is approving businesses;
// everything else is a burden") cuts it to what the job needs:
//
//   approvals — always: the home («מה מחכה לטיפול») and the businesses table,
//               both carrying the pending-approval count.
//   queues    — the secondary moderation queues (admin/queues.js, ONE source
//               shared with the home page). A queue is listed only while it
//               has items; reports stay at 0 (safety signal, MEH-217 card).
//   more      — management screens with no queue semantics, collapsed by
//               default (Shopify-admin pattern: a collapsible secondary group).
//
// Dropped from the nav, NOT deleted: /admin/group-buys (0 group buys in
// production, the card's own tooltip said «לא פעיל כרגע»). /admin/help is the
// last item of «עוד» — one place, so the phone strip (which flattens the
// sections) reaches it too. Every route still answers by URL.
const NAV_SECTIONS = [
  {
    key: "approvals",
    items: [
      { href: "/admin", key: "dashboard", Icon: Gauge, stat: "pending_producers" },
      { href: "/admin/producers", key: "producers", Icon: Storefront, stat: "pending_producers" },
    ],
  },
  { key: "queues", items: QUEUES },
  {
    key: "more",
    collapsible: true,
    items: [
      { href: "/admin/users", key: "users", Icon: Users },
      { href: "/admin/content", key: "content", Icon: Note },
      // MEH-3672: read-only index of every string on the site (item 6 of MEH-3652).
      { href: "/admin/copy", key: "copy", Icon: TextAa },
      { href: "/admin/outreach", key: "outreach", Icon: Megaphone },
      { href: "/admin/reviews", key: "reviews", Icon: Star },
      { href: "/admin/analytics", key: "analytics", Icon: ChartLineUp },
      // AI-visibility test (PR #6544, review item 15): run it and follow it.
      { href: "/admin/ai-visibility", key: "ai_visibility", Icon: ChatsCircle },
      // MEH-3182: read-only billing view (placement: Sapir's card, 14/11).
      { href: "/admin/billing", key: "billing", Icon: Receipt },
      // MEH-3306: read-only audit log of admin changes.
      { href: "/admin/audit-log", key: "audit_log", Icon: ClockCounterClockwise },
      // MEH-3404: the emails the site sent, and sending one again.
      { href: "/admin/emails", key: "emails", Icon: EnvelopeSimple },
      // MEH-3327: posts queued for Mehamakor's Instagram and Facebook.
      { href: "/admin/social-posts", key: "social_posts", Icon: InstagramLogo },
      { href: "/admin/settings", key: "settings", Icon: GearSix },
      { href: "/admin/help", key: "help", Icon: Question },
    ],
  },
];

// MEH-2070 (A-narrow) once marked every /admin screen except the approvals
// queue as desktop-only, with a banner («המסך הזה זמין במחשב»). MEH-2426
// removed both: every admin table is now one card per row below md
// (globals.css .table-stack) and every /admin screen was measured at 375 with
// no control off-screen, so the banner had become untrue — and it was the
// first thing an admin saw above a queue she could not operate.

// MEH-2399: the provider sits above the shell so the shell (badges) and the
// page (home) both read its one fetch. It fetches only for an admin.
export default function AdminLayout({ children }) {
  const { user } = useAuth();
  const pathname = usePathname();
  return (
    <AdminDashboardProvider enabled={user?.role === "admin"} refreshKey={pathname}>
      <AdminShell>{children}</AdminShell>
    </AdminDashboardProvider>
  );
}

function AdminShell({ children }) {
  const t = useTranslations("admin");
  const tDenied = useTranslations("errors.access_denied.admin");
  const tAccount = useTranslations("account.menu");
  const { user, loading, logout, authUnreachable } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  // MEH-4467 (WCAG 2.4.2): every admin screen is named by its own heading; they
  // all carried the home page's title.
  useDashboardTitle(null, useLocale(), pathname, 0, true);
  // Per-queue counts for the sidebar badges + the queue filter. MEH-2359: the
  // whole `stats` object is kept — one number per queue (admin/queues.js), not
  // the old aggregate that summed six queues (incl. home_products, MEH-796)
  // into a single badge that said nothing about WHERE to go. MEH-2399: read
  // from the one shared /admin/dashboard fetch (admin/dashboard-data.js), which
  // the home page reads too — one request per admin navigation, not two.
  const { data: dashboard, loadError } = useAdminDashboard();
  const stats = dashboard?.stats ?? null;
  // MEH-2096: whether the counts are unknown (fetch failed) rather than zero.
  const countsError = loadError;
  // MEH-3818: the counts have answered (or failed). Until then the phone strip
  // holds its height with a placeholder and the home's logout button waits:
  // the queue tabs used to appear in the middle of the strip and push the
  // others aside, and the button sat under the home's short skeleton and
  // dropped ~420px when the home filled in (0.09 layout shift on a slow phone).
  // Latched: a refetch clears loadError while data is still null, so the
  // raw condition flips back to false on every navigation after one failure
  // and the strip would lose its tabs each time. Capped at COUNTS_WAIT_MS so
  // a slow or hanging read never holds the strip empty for the 15 s timeout.
  const [countsKnown, setCountsKnown] = useState(false);
  if (!countsKnown && (stats !== null || countsError)) setCountsKnown(true);
  useEffect(() => {
    const timer = setTimeout(() => setCountsKnown(true), COUNTS_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);

  // MEH-1599: same 401/403 split as producer/dashboard/DashboardLayoutClient.jsx:53 — an
  // authenticated non-admin gets the in-app denied state below, NOT a bounce
  // through /login to "/" (LoginClient.jsx:89-91 replace()s an authenticated
  // visitor straight past the form). Only a genuinely unauthenticated visitor
  // is redirected, and now with ?redirect= so she returns to her target.
  // `router` is next/navigation by MEH-731's explicit choice; `pathname` is
  // the locale-stripped one, which is exactly what ?redirect= wants.
  // MEH-3172: a stored token whose /auth/me never answered is not "signed
  // out" — that state renders a retry below instead of the /login push.
  const isUnreachable = !loading && !user && authUnreachable;
  const isUnauthenticated = !loading && !user && !authUnreachable;
  const isDenied = !loading && !!user && user.role !== "admin";

  useEffect(() => {
    if (!isUnauthenticated) return;
    router.push(`/login?redirect=${encodeURIComponent(pathname)}`);
  }, [isUnauthenticated, pathname, router]);

  // The phone menu sheet: holds the path it was opened on, so it is closed
  // again on the next page (a pick from it navigates) with no effect.
  const [menuOpenOn, setMenuOpenOn] = useState(null);
  const takesOver = useEntryPlaceholderShown(loading || !user, pathname);
  // Cleared on the next page, so going back to the page it was opened on
  // does not find it open again.
  if (menuOpenOn !== null && menuOpenOn !== pathname) setMenuOpenOn(null);
  const menuOpen = menuOpenOn === pathname;

  // The phone bar's live height, published as `--admin-strip-h` so a sticky
  // bar on an admin page (the edit page's section jump row) sticks below it
  // instead of sliding under it. A callback ref with a cleanup (React 19): the
  // bar mounts only after auth resolves. display:none (md+) measures 0.
  const stripBoxRef = useCallback((el) => {
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const root = document.documentElement;
    const publish = () =>
      root.style.setProperty("--admin-strip-h", `${Math.round(el.getBoundingClientRect().height)}px`);
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--admin-strip-h");
    };
  }, []);

  // 403 — rendered in place. The two admin pages that repeat this guard
  // (producers/new/page.js:16, producers/[id]/edit/page.js:20) never mount,
  // so exactly ONE denied state can render.
  if (isDenied) {
    return (
      <div data-testid="access-denied" className="max-w-7xl mx-auto px-4">
        <EmptyState
          icon={Lock}
          title={tDenied("heading")}
          description={tDenied("message")}
          ctaLabel={tDenied("home")}
          ctaHref={publicHome()}
        />
      </div>
    );
  }

  if (isUnreachable) return <AuthUnreachableState className="max-w-7xl mx-auto px-4" />;

  if (loading || !user) {
    // MEH-2599: brand mark instead of the bare «בטעינה…» line; same copy, sr-only.
    return <BrandLoader label={t("common.loading_f")} className="max-w-7xl mx-auto px-4 py-12" />;
  }

  const isActive = (href) => {
    if (href === "/admin") return pathname === "/admin";
    return pathname === href || pathname.startsWith(href + "/");
  };

  // MEH-1701: ONE owner for the badge decision, consumed by BOTH navs (desktop
  // sidebar + mobile strip). MEH-2096: a failed fetch returns the UNKNOWN
  // sentinel on the approvals items so the badge says "I don't know" instead of
  // "zero" on the one queue with no automatic fallback. A real 0 renders no
  // badge. MEH-2359: every item declares its own `stat` key; queues carry the
  // count that decides whether they are listed at all.
  const COUNT_UNKNOWN = "!";
  const badgeCountFor = (item) => {
    if (!item.stat) return null;
    if (countsError) return item.stat === "pending_producers" ? COUNT_UNKNOWN : null;
    const n = queueCount(stats, item);
    return n !== null && n > 0 ? n : null;
  };
  const itemsOf = (section) =>
    section.key === "queues" ? visibleQueues(stats, countsError, isActive) : section.items;
  // Phone (design review 24/12): a tab strip cut its third tab to one letter and
  // «עוד» opened a loose wrap. One button now opens the sidebar's own grouped
  // list, and the bar names the page the admin is on.
  const allItems = NAV_SECTIONS.flatMap((section) => section.items);
  // A screen with no nav entry (/admin/group-buys) is not labelled as another one.
  const current = allItems.find((item) => isActive(item.href));
  // The closed menu hides every queue's own badge, so the button carries the
  // sum: new businesses plus every queue with something waiting.
  const waiting = [allItems[0], ...QUEUES].reduce((sum, item) => sum + (queueCount(stats, item) ?? 0), 0);
  let pendingCount = waiting > 0 ? waiting : null;
  if (countsError) pendingCount = COUNT_UNKNOWN;

  const badgeProps = (badgeCount) => ({
    "aria-label":
      badgeCount === COUNT_UNKNOWN
        ? t("common.error_loading")
        : t("common.items_pending_label", { count: badgeCount }),
    title:
      badgeCount === COUNT_UNKNOWN
        ? t("common.error_loading")
        : t("common.items_pending_title", { count: badgeCount }),
  });

  const renderSidebarItem = (n) => {
    const active = isActive(n.href);
    const Icon = n.Icon;
    const badgeCount = badgeCountFor(n);
    return (
      <Link
        key={n.href}
        href={n.href}
        // The phone menu closes on a pick, the current screen's included.
        onClick={() => setMenuOpenOn(null)}
        className={`flex items-center gap-2.5 min-h-touch md:min-h-0 px-3 py-2.5 rounded-sm text-sm transition ${
          active
            ? "bg-primary text-white"
            : "text-fg-muted hover:bg-background hover:text-text"
        }`}
        aria-current={active ? "page" : undefined}
      >
        <Icon size={18} weight={active ? "fill" : "regular"} />
        <span className="flex-1">{t(`layout.nav.${n.key}`)}</span>
        {badgeCount !== null && (
          <span
            className="bg-warning-200 text-warning-900 text-2xs font-bold px-2 py-0.5 rounded-full leading-none"
            {...badgeProps(badgeCount)}
          >
            {badgeCount}
          </span>
        )}
      </Link>
    );
  };

  return (
    // data-admin-root: every table element under it stacks below md by default
    // (globals.css, MEH-2426 / MEH-3531); `.table-keep` opts one out.
    // loader-instant: on the page the admin entered by, its placeholder takes
    // over from the BrandLoader above, if that one was seen.
    <div data-admin-root className={`flex flex-col md:flex-row min-h-svh ${takesOver ? "loader-instant" : ""}`}>
      {/* MEH-4318: light sidebar in the site's own palette, like the owner
          dashboard's nav (was dark green, the last dark panel on the site).
          RTL, so it's on the right. */}
      <aside className="hidden md:flex fixed top-16 start-0 bottom-0 w-60 bg-surface-card border-e border-border text-text flex-col z-40">
        <div className="px-5 py-6 border-b border-border">
          <p className="font-headline-md text-xl text-text">{t("common.brand_admin")}</p>
          <p className="text-fg-muted text-xs mt-1">{user.name}</p>
        </div>
        <nav className="flex-1 px-3 py-4 overflow-y-auto">
          {NAV_SECTIONS.map((section) => {
            const items = itemsOf(section);
            const label = (
              <p className="text-xs text-fg-muted px-3 pb-1">
                {t(`layout.nav_sections.${section.key}`)}
              </p>
            );
            // «עוד» — collapsed by default; the items stay in the DOM (a
            // <details> keeps its children mounted), so deep links and the
            // MEH-217 nav-presence spec are unaffected. It opens itself when
            // the current page is one of its items (a deep link into
            // /admin/settings must show where you are); otherwise the
            // open/closed state is per page load, deliberately: nothing to
            // persist.
            if (section.collapsible) {
              const containsActive = items.some((i) => isActive(i.href));
              return (
                <details
                  key={section.key}
                  className="pt-4 group"
                  data-testid={`admin-nav-${section.key}`}
                  open={containsActive || undefined}
                >
                  {/* MEH-3539: min-h-6 = axe target-size (24px); was 20px tall. */}
                  <summary className="flex min-h-6 items-center gap-1 text-xs text-fg-muted px-3 pb-1 cursor-pointer list-none select-none hover:text-text">
                    <span>{t(`layout.nav_sections.${section.key}`)}</span>
                    <CaretDown size={12} className="transition group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <div className="space-y-1">{items.map(renderSidebarItem)}</div>
                </details>
              );
            }
            return (
              <div key={section.key} className="space-y-1 pt-4 first:pt-0">
                {label}
                {items.map(renderSidebarItem)}
              </div>
            );
          })}
        </nav>
        <div className="px-5 py-4 border-t border-border text-xs">
          <BackLink href={publicHome()} label={t("common.back_home")} />
        </div>
      </aside>

      {/* Phone: the page's name and the menu button. MEH-2587: sticks below the
          LIVE header height (`--chrome-top`, published by Header.jsx). */}
      <div ref={stripBoxRef} data-top-bar="always" data-testid="admin-phone-bar" className="md:hidden w-full flex items-center justify-between gap-3 px-3 py-2 bg-background border-b border-border sticky top-[var(--chrome-top,82px)] z-40">
        <p className="min-w-0 text-sm font-semibold text-text" data-testid="admin-phone-current">
          {current ? t(`layout.nav.${current.key}`) : t("common.brand_admin")}
        </p>
        <Pressable
          type="button"
          data-testid="admin-menu-toggle"
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpenOn(pathname)}
          className="shrink-0 flex items-center min-h-touch gap-2 px-3 rounded-sm border border-border text-sm text-text focus-ring"
        >
          <List size={18} aria-hidden="true" />
          {t("layout.menu")}
          {pendingCount !== null && (
            <span
              className="bg-warning-200 text-warning-900 text-2xs font-bold px-1.5 py-0.5 rounded-full leading-none"
              {...badgeProps(pendingCount)}
            >
              {pendingCount}
            </span>
          )}
        </Pressable>
      </div>
      {menuOpen && (
        <Dialog onClose={() => setMenuOpenOn(null)} mobileSheet label={t("layout.menu")} testId="admin-menu">
          <div className="flex items-center justify-between gap-3 pb-2">
            <p className="text-base font-semibold text-text">{t("layout.menu")}</p>
            <Pressable
              type="button"
              data-testid="admin-menu-close"
              onClick={() => setMenuOpenOn(null)}
              aria-label={t("common.close")}
              className="flex h-11 w-11 items-center justify-center rounded-full text-fg-muted hover:text-text focus-ring"
            >
              <X size={20} aria-hidden="true" />
            </Pressable>
          </div>
          <nav aria-label={t("layout.menu")}>
            {NAV_SECTIONS.map((section) => (
              <div key={section.key} className="space-y-1 pt-4 first:pt-0">
                <p className="text-xs text-fg-muted px-3 pb-1">{t(`layout.nav_sections.${section.key}`)}</p>
                {itemsOf(section).map(renderSidebarItem)}
              </div>
            ))}
          </nav>
        </Dialog>
      )}

      {/* Content — offset by sidebar width on desktop. MEH-3026 (F3): a div,
          not <main> — the root layout's <main id="main-content"> already wraps
          every page, and a second main landmark nested in it is an a11y defect
          (one main per document). */}
      <div data-testid="admin-content" className="flex-1 md:ms-60 min-w-0 p-5 md:p-8">
        {children}
        {/* MEH-2533: below md /admin had no way out. The header avatar menu
            is md+ only (Header.jsx UserMenu `hidden md:block`) and BottomNav,
            whose account sheet carries «התנתקות», is gated off this subtree
            (MEH-2359). Same key, icon and markup as the owner dashboard's
            (MEH-2490, producer/dashboard/DashboardLayoutClient.jsx); no new copy. After
            logout the 401 branch above sends her to /login. */}
        {/* MEH-2728: only on the panel's home, and muted — same reasoning
            as the owner dashboard (DashboardLayoutClient.jsx). */}
        {pathname === "/admin" && countsKnown && (
          <div className="md:hidden flex justify-center px-4 pt-6 pb-2">
            <Pressable
              type="button"
              data-testid="admin-mobile-logout"
              onClick={logout}
              className="inline-flex items-center gap-2 min-h-touch px-4 text-sm font-medium text-fg-muted hover:text-text focus-ring rounded-sm"
            >
              <SignOut size={18} aria-hidden="true" />
              {tAccount("logout")}
            </Pressable>
          </div>
        )}
      </div>
    </div>
  );
}
