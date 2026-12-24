// @ts-check
"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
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
  const tHome = useTranslations("errors.not_found");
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
  // The same latch without the timer: the counts themselves have answered.
  // When the timer drew the strip first, every tab that can carry a count
  // keeps a hidden badge's width until they do, so a late answer of 1–9
  // moves no tab. A late 0 still drops that width (and a queue at 0 leaves
  // the strip): the slow path only, where the tabs had no number to show.
  const [countsAnswered, setCountsAnswered] = useState(false);
  if (!countsAnswered && (stats !== null || countsError)) setCountsAnswered(true);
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

  // MEH-2426: the phone nav strip is ~1700px wide and always opened at its
  // start, so on a queue further along (חוויות, מתכונים) the highlighted tab
  // sat off-screen or half-cut. Bring the current tab into view — by scrolling
  // the STRIP only (scrollIntoView would also scroll the page vertically).
  // Re-runs when the counts land, because they decide which queues exist, and
  // when the tabs first appear (countsKnown): on a slow read the COUNTS_WAIT_MS
  // timer shows the tabs before the counts land, and without countsKnown here
  // nothing re-ran, so the strip sat at its start until they did (staging run 48362357901).
  // MEH-3870: a LAYOUT effect, so the strip is scrolled before the browser
  // paints the tabs. In a plain effect the tabs were painted at the strip's
  // start for a frame and then jumped ~1100px sideways (CLS 0.107 on a phone).
  const stripRef = useRef(null);
  // The phone «עוד» panel: holds the path it was opened on, so it is closed
  // again on the next page (a pick from it navigates) with no effect.
  const [moreOpenOn, setMoreOpenOn] = useState(null);
  const takesOver = useEntryPlaceholderShown(loading || !user, pathname);
  // Cleared on the next page, so going back to the page it was opened on
  // does not find it open again.
  if (moreOpenOn !== null && moreOpenOn !== pathname) setMoreOpenOn(null);
  const moreOpen = moreOpenOn === pathname;
  useLayoutEffect(() => {
    const strip = stripRef.current;
    const current = strip?.querySelector('[aria-current="page"]');
    if (!strip || !current) return;
    const s = strip.getBoundingClientRect();
    const c = current.getBoundingClientRect();
    if (c.left >= s.left && c.right <= s.right) return;
    strip.scrollBy({ left: c.left - s.left - (s.width - c.width) / 2 });
  }, [pathname, stats, countsError, user, countsKnown]);

  // The phone strip's live height, published as `--admin-strip-h` so a sticky
  // bar on an admin page (the edit page's section jump row) sticks below it
  // instead of sliding under it. A callback ref with a cleanup (React 19): the
  // strip mounts only after auth resolves, and its height changes when the
  // «עוד» panel opens. display:none (md+) measures 0.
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
          ctaLabel={tHome("home")}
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
  // Phone strip (design pass 10/12, item 3): the approvals and the live
  // queues stay in the strip; the «עוד» section folds behind one «עוד» tab
  // that opens its items below the strip, like the sidebar's <details>. The
  // strip was ~1700px wide with every item inline. The current page always
  // has a tab in the strip: a «עוד» page or a queue shows its own tab FIRST,
  // at the strip's start, where it is in view with no scroll, and badges
  // that land after the counts grow tabs after it, not before it (MEH-3870:
  // as the last tab it moved 0.002 CLS when the counts answered late).
  const moreSection = NAV_SECTIONS.find((section) => section.collapsible);
  const activeMore = moreSection.items.find((item) => isActive(item.href)) || null;
  const activeQueue = QUEUES.find((item) => isActive(item.href)) || null;
  const lead = activeMore || activeQueue;
  const stripItems = [
    ...(lead ? [lead] : []),
    ...NAV_SECTIONS.filter((section) => !section.collapsible)
      .flatMap((section) => itemsOf(section))
      .filter((item) => item !== lead),
  ];
  const moreRest = moreSection.items.filter((item) => item !== activeMore);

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

  const renderStripTab = (n) => {
    const active = isActive(n.href);
    const Icon = n.Icon;
    // MEH-1701: the same badge the desktop sidebar shows — an admin
    // on a phone could not see anywhere in the nav that a queue is
    // waiting. Same decision source (badgeCountFor), smaller pill.
    const badgeCount = badgeCountFor(n);
    const reserveBadge = !countsAnswered && Boolean(n.stat);
    return (
      <Link
        key={n.href}
        href={n.href}
        className={`flex items-center min-h-touch gap-1.5 px-3 py-1.5 rounded-sm text-xs transition ${
          active ? "bg-primary text-white" : "text-fg-muted"
        }`}
        aria-current={active ? "page" : undefined}
      >
        <Icon size={14} />
        {t(`layout.nav.${n.key}`)}
        {badgeCount !== null && (
          <span
            className="bg-warning-200 text-warning-900 text-2xs font-bold px-1.5 py-0.5 rounded-full leading-none"
            {...badgeProps(badgeCount)}
          >
            {badgeCount}
          </span>
        )}
        {reserveBadge && (
          <span aria-hidden="true" className="invisible text-2xs font-bold px-1.5 py-0.5 leading-none">
            1
          </span>
        )}
      </Link>
    );
  };

  const renderSidebarItem = (n) => {
    const active = isActive(n.href);
    const Icon = n.Icon;
    const badgeCount = badgeCountFor(n);
    return (
      <Link
        key={n.href}
        href={n.href}
        className={`flex items-center gap-2.5 px-3 py-2.5 rounded-sm text-sm transition ${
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

      {/* Mobile: horizontal scrollable nav. MEH-2587: sticks below the LIVE
          header height (`--chrome-top`, published by Header.jsx) — `top-16`
          (64px) parked it under the 82px header, hiding the top 18px of the
          tabs once the page scrolled (Sapir's iPhone screenshot, 29/10). */}
      <div ref={stripBoxRef} data-top-bar="always" className="md:hidden w-full flex flex-wrap items-center bg-background border-b border-border sticky top-[var(--chrome-top,82px)] z-40">
        {/* MEH-3870: the nav itself is the scroller, so its own box never moves
            when the tabs replace the placeholder and the strip scrolls to the
            current one; only new tab nodes appear inside it. */}
        {/* The «עוד» toggle sits outside the scroller, pinned at the strip's
            end (a flex sibling of the scroller), so it is in view however many
            queues are live. It is drawn from the first frame (static copy, and
            the «עוד» list needs no counts), so its box never moves the tabs. */}
        <nav ref={stripRef} data-testid="admin-tab-strip" className="flex-1 min-w-0 flex gap-1 px-3 py-2 whitespace-nowrap overflow-x-auto">
          {!countsKnown && (
            // Same box as one tab, so the strip has its final height at once.
            <span aria-hidden="true" className="invisible flex items-center min-h-touch gap-1.5 px-3 py-1.5 text-xs">
              <Gauge size={14} />
              {t("layout.nav.dashboard")}
            </span>
          )}
          {countsKnown && stripItems.map((item) => renderStripTab(item))}
        </nav>
        <Pressable
          type="button"
          data-testid="admin-more-toggle"
          aria-expanded={moreOpen}
          aria-controls="admin-more-panel"
          onClick={() => setMoreOpenOn(moreOpen ? null : pathname)}
          className={`shrink-0 me-3 flex items-center min-h-touch gap-1.5 px-3 py-1.5 rounded-sm text-xs transition focus-ring ${
            moreOpen ? "bg-surface-card text-text" : "text-fg-muted"
          }`}
        >
          {t("layout.nav_sections.more")}
          <CaretDown size={12} className={`transition ${moreOpen ? "rotate-180" : ""}`} aria-hidden="true" />
        </Pressable>
        {moreOpen && (
          <div id="admin-more-panel" data-testid="admin-more-panel" className="basis-full flex flex-wrap gap-1 px-3 pb-2">
            {moreRest.map((item) => renderStripTab(item))}
          </div>
        )}
      </div>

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
