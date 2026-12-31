// @ts-check
"use client";

/**
 * Header — the site's top bar: the logo, the main navigation, search and the
 * account menu (with the appearance picker). Its band does not change with
 * scroll (MEH-4059).
 */
import { THEME_CHOICES, applyThemeChoice } from "@/lib/theme-choice";
import { useThemeChoice } from "@/lib/use-theme-choice";
import { ThemeIcon, ThemePreview, THEME_CARD_OPTION } from "@/components/ThemePicker";
// MEH-2578: Link and useRouter from here too — next/link and next/navigation's
// router dropped the /en prefix (the search button pushed /en readers to the
// Hebrew /producers).
import { loginLinkFor } from "@/lib/safe-redirect";
import { Link, usePathname } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-3628
// MEH-2850: every Link element in the site chrome carries prefetch={false}. The
// chrome is on screen on EVERY page, and since #4260 its targets (/, /about,
// /privacy, /login, /register) are static, so Next prefetches them IN FULL —
// their page JS plus the shared [locale] layout payload (~56 KB gz, mostly the
// messages the page already has). Measured 10/11: +121 KB JS on /map and
// +137 KB on /events after load, gone when only those prefetches are blocked.
// Navigation still works; it fetches on tap. Guarded by ChromePrefetchGuard.test.js.
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { useTranslations, useLocale } from "next-intl";
import { useHydrated } from "@/lib/use-client-store";
import LogoLockup from "@/components/brand/LogoLockup";
import SeedMark from "@/components/brand/SeedMark";
import DiscoverySearchBar, { SearchPillContent } from "@/components/DiscoverySearchBar";
import { requestDiscoveryLocation, useHeaderDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";
import { SEARCH_SCOPES } from "@/lib/offer-search";
import { pageHasOwnSearch } from "@/lib/page-search";
import { DISCOVERY_FILTER_ANCHOR_ID } from "@/lib/discovery-filter-anchor";
import { useHistoryChromePath } from "@/lib/use-history-chrome-path";
import "@/lib/use-back-closes"; // its popstate listener has to be added before Next's (see the file)
import { ACCOUNT_MENU_ICONS } from "@/components/account-menu-icons"; // MEH-4315
import { useMyOrdersNavGate } from "@/lib/use-my-orders-nav-gate"; // MEH-3525
import { useListMap } from "@/lib/card-view";
import { itemsForSurface, labelKeyFor, NAV_ITEMS, REQUIRED_NAV } from "@/lib/nav-registry";
import HeaderAccountButton from "@/components/HeaderAccountButton";
import AssistantButton from "@/components/AssistantButton";
import { FLOATING_ICON, FLOATING_PRESS } from "@/components/ui/FloatingShadow";
import { assistantInHeaderOnly } from "@/lib/business-chat";
import { openSiteChat } from "@/lib/business-chat";
import HeaderCartLink from "@/components/HeaderCartLink"; // MEH-4069 follow-up: «העגלות שלי»
import { hasBottomNav, isAdminRoute, isOwnerDashboardRoute } from "@/lib/bottom-nav-routes";
import LanguageToggle, { LanguageNames } from "@/components/LanguageToggle";
import Avatar from "@/components/ui/Avatar";
import Pressable from "@/components/ui/Pressable";
import { buttonLook } from "@/components/ui/Button";
import dynamic from "next/dynamic";
import { WindowLoading, windowChunk } from "@/components/ui/window-chunk";
import { optionalChunk } from "@/lib/optional-chunk";
import { localePrefix } from "@/i18n/languages";
import { useDismiss } from "@/lib/use-dismiss";
// MEH-3080: the search sheet (HeroSearch + its suggestions) loads on first open.
// optionalChunk (MEH-3946): if the chunk fails to load, the header stays and
// only the sheet is missing.
const HeaderSearchSheet = dynamic(windowChunk(() => import("@/components/HeaderSearchSheet"), "HeaderSearchSheet"), { ssr: false, loading: WindowLoading });

/**
 * MEH-1703 chunk 2 — ORDER stays here, identity comes from the registry.
 *
 * Until MEH-3080 the Header kept its own link order here, apart from the
 * BottomNav's. Now only the account menu's order is kept (below); the
 * registry supplies each item's `href` and its per-surface `labelKey`.
 *
 * An id listed here that the registry does not declare for this surface is
 * simply dropped — but it cannot go unnoticed, because
 * __tests__/NavRegistryParity.test.jsx compares the rendered link set against
 * the registry for every auth state.
 */
// The page links beside the logo («גלו», «מפה») are the registry's `row` items in
// REQUIRED_NAV order (Sapir 31/12; MEH-3080 had taken the row out on 11/12).
// «אירועים», «הזדמנויות» and «אודות» are still the Footer's on desktop.
const HEADER_MENU_ORDER = [
  "producerDashboard",
  "staffOrders", // MEH-3526
  "producerPublicPage",
  "favorites",
  "myOrders", // MEH-3698: group buys and bags are in it too
  "settings",
  "admin",
];

/** Order a surface's registry entries by an explicit shell-local sequence. */
function orderedForSurface(surface, state, order) {
  const byId = new Map(
    itemsForSurface(surface, state).map((entry) => [entry.item.id, entry]),
  );
  return order.map((id) => byId.get(id)).filter(Boolean);
}

// --header-side (globals.css) is what the logo and the page links take. Home's
// search docks between the two sides by the same number (HomeHero.jsx).
const HEADER_SIDE = "md:min-w-[var(--header-side)]";
const HEADER_SIDE_WIDE = "md:min-w-[max(12.5rem,var(--header-side))]";

const HEADER_ROW = REQUIRED_NAV.filter((id) => NAV_ITEMS.find((item) => item.id === id)?.surfaces.header?.row);

/** «גלו» and «מפה», from md up (the phone has them in BottomNav). */
function HeaderPageLinks({ user, pathname }) {
  const t = useTranslations();
  const intent = useIntentPrefetch();
  const listMap = useListMap();
  const state = { signedIn: !!user, role: user?.role ?? null };
  return (
    <div className="hidden shrink-0 items-center md:flex lg:ms-4 lg:gap-1" data-testid="header-page-links">
      {orderedForSurface("header", state, HEADER_ROW).map(({ item, surface }) => {
        const current = pathname === item.href;
        // Over a list, its own businesses on the map, as the bottom bar's tab.
        const href = (item.id === "map" && listMap) || item.href;
        return (
          <Link key={item.id} prefetch={false} href={href} {...(current ? {} : intent(href))}
            aria-current={current ? "page" : undefined}
            className={`focus-ring inline-flex min-h-touch min-w-touch items-center justify-center whitespace-nowrap rounded-full px-1 text-base transition-colors duration-fast ease-quart hover:text-primary lg:px-2 ${current ? "font-semibold text-primary" : "text-text"}`}>
            {t(surface.labelKey)}
          </Link>
        );
      })}
    </div>
  );
}

const isWorkArea = (pathname) => isAdminRoute(pathname) || isOwnerDashboardRoute(pathname);

/** On a phone the cart is here only where there is no bottom bar and the
 *  screen is a shopper's (MEH-4821). */
const cartLinkClass = (pathname) => (hasBottomNav(pathname) || isWorkArea(pathname) ? "max-md:hidden" : "");

/** @type {typeof HeaderSearchSheet | null} */
let fetchedSearchSheet = null;
/**
 * The search sheet, drawn inside the tap (MEH-4467): dynamic() suspends on its first render even with
 * its chunk here, so focus came after the tap and iPhones showed no keyboard. Chosen once per opening,
 * so a chunk that lands late never replaces a sheet someone is typing in.
 * @param {import("react").ComponentProps<typeof HeaderSearchSheet>} props
 */
function SearchSheet(props) {
  const [Sheet] = useState(() => fetchedSearchSheet ?? HeaderSearchSheet);
  return <Sheet {...props} />;
}

/** The phone's account button in the owner dashboard and the admin (MEH-4821). */
function WorkAreaAccount({ user, authLoading, logout }) {
  if (user) return <HeaderAccountButton user={user} logout={logout} />;
  if (!authLoading) return null;
  // Its place while /auth/me answers, so the search beside it does not shrink.
  return <span aria-hidden="true" data-testid="header-account-slot" className="size-touch shrink-0 md:hidden" />;
}

/**
 * MEH-4847: the header's search words, out of Header() so the component stays
 * readable (sonarjs/cognitive-complexity). Pure: the same path, page toolbar
 * and translations give the same labels as when this sat inline.
 * @param {string | null} pathname
 * @param {any} mobileToolbar
 * @param {(key: string) => string} t
 * @param {any} user
 */
function headerSearchLabels(pathname, mobileToolbar, t, user) {
  const fromHome = pathname === "/";
  // What the page's own search covers, from the one list the page reads too.
  // A page that registered without a search of its own (nothing on it yet)
  // gets the whole site's search and its words.
  const offerSearchKey = !mobileToolbar || mobileToolbar.scopedSearch ? SEARCH_SCOPES[pathname]?.label ?? null : null;
  // The owner's words from the first frame, before the dashboard registers its
  // search; order staff and an organizer keep the site's.
  const ownerPending = !mobileToolbar && isOwnerDashboardRoute(pathname) && (!user || (user.role === "producer" && user.producer_kind !== "organizer"));
  const searchLabel = offerSearchKey ? t(`search.offer_scope.${offerSearchKey}`) : mobileToolbar?.searchLabel ?? (ownerPending ? t("search.offer_scope.owner_label") : undefined);
  // The header action stays short while the search sheet names its business scope.
  const committedSearch = pathname === "/producers" || pathname === "/map" ? mobileToolbar?.searchQuery : undefined;
  const searchActionLabel = [searchLabel ?? t("home.search.sr_label"), committedSearch].filter(Boolean).join(" · ");
  // The phone pill shows a short «חיפוש» (the long «חפשו מוצר או בית עסק»
  // was cut to «חפשו מוצר או בי…» at 390px; Amazon «Search Amazon», Wolt
  // «חיפוש באתר»: a placeholder fits its box). The long words stay in its
  // name, which always contains what it shows (WCAG 2.5.3, review 15/12).
  // A scoped page (group buys, bags) says the scope in the name and in the
  // sheet: next to the city and «סינון», even «חיפוש בקבוצות» was cut at 390
  // to «חיפוש בק…» (22/12).
  const visibleSearchLabel = committedSearch || (mobileToolbar?.askBusiness || offerSearchKey ? t("nav.search_label") : searchLabel ?? t("nav.search_label"));
  // The desktop field has room for the full words, so it never takes the
  // phone's short label (Sapir 15/12: a phone-only fix had shortened the
  // desktop field to «חיפוש» on every page). One label per width, so a
  // change to one cannot leak into the other.
  const desktopSearchLabel = committedSearch || searchLabel || t("home.search.sr_label");
  const mobileSearchName = searchActionLabel.includes(visibleSearchLabel) ? searchActionLabel : `${visibleSearchLabel} · ${searchActionLabel}`;
  // A hub's city narrows its offers, not the separate global business search.
  const mobileSearchScope = fromHome || pathname === "/map" || pathname === "/producers" ? mobileToolbar?.scopeLabel : undefined;
  return {
    offerSearchKey,
    searchLabel,
    searchActionLabel,
    visibleSearchLabel,
    desktopSearchLabel,
    mobileSearchName,
    mobileSearchScope,
  };
}

/**
 * Header — MEH-643 (S3 chunk 4) floating-pill navbar. Global chrome,
 * mounted once in app/[locale]/layout.js. Replaces the MEH-29 full-width
 * sticky bar with a centered floating pill, while preserving every
 * auth-aware behavior the bar carried (MEH-39 UserMenu, MEH-669 CTA role
 * gate, MEH-475 LanguageToggle, "/" search shortcut). The email-verify
 * banner was extracted to VerifyBanner.jsx (MEH-731) so it no longer grows
 * the floating band. usePathname comes from `@/i18n/navigation` (locale-
 * stripped: "/" on /he and /en) — next/navigation's is locale-prefixed and
 * broke isHomepage/isActive on the homepage (MEH-731).
 *
 * Positioning (MEH-896): only the PILL section is `sticky top-0` (the
 * <header> wrapper around it). The MEH-884 homepage trust strip is
 * rendered as a normal-flow sibling BEFORE the <header>, so it scrolls
 * away with the page; the pill stays at the top on every page. The
 * <header> band is cream (`bg-background`) on every page and at every scroll
 * position since MEH-4059 (06/12); it was transparent on the home page under
 * 60px before, switched by a scroll listener.
 *
 * MEH-947: surface is three-way (see the surface ternary below). The two
 * homepage states are unchanged; INNER pages (!isHomepage) now render a SOLID
 * cream pill instead of the /60 glass so page content no longer bleeds through
 * the translucent header as it scrolls underneath (reported on the producer-
 * registration wizard — headings + the short_description counter looked clipped).
 *
 * MEH-4161 (03/12): the homepage pill is solid too now. The glass described
 * below (/85 at rest, /60 scrolled, backdrop-blur) is history: on iOS Safari a
 * backdrop-filter inside the sticky header dropped the pill's content for a
 * few frames on Back while the blur kept painting (WebKit bug 298709). Only
 * the <header> band still differed then (transparent on the home page at
 * rest); MEH-4059 made it one cream band everywhere.
 *
 * MEH-4315 (04/12): the avatar dropdown (UserMenu) has the phone sheet's
 * look — name and photo on top, an icon per row from the shared
 * components/account-menu-icons.js — and the language switch moved from the
 * pill into it as a row. A signed-out desktop visitor switches from the footer.
 *
 * HISTORY (pre-MEH-4161, kept for context — not current behaviour):
 * Two surface states (reuse MEH-29 scroll machinery verbatim). MEH-890 chunk 2
 * gave the at-rest pill its own glass surface + dark ink (no scrim), so the two
 * states now differ only in glass opacity / padding, not ink:
 *   - at rest    → `transparent = isHomepage && scrollY < 60`: pill is SOFT
 *     glass — translucent cream `bg-background/70` + 12px backdrop-blur (opaque
 *     `bg-background` fallback), hairline border, resting shadow. Ink is DARK
 *     (same as scrolled), logo NOT inverted, no scrim. Only the surface-free
 *     trust strip above the pill keeps cream ink + its own (strengthened)
 *     text-shadow over the hero.
 *   - scrolled   → scrolled OR any inner page (no hero): MEH-896 chunk 2
 *     LIGHTER translucent glass — `bg-background/60` (was /85 pre-chunk-2)
 *     + 12px backdrop-blur where supported, solid `bg-background` fallback
 *     via `supports-[backdrop-filter]`, 1px `border-border`, green resting
 *     shadow, dark ink. Lighter than the solid hero search card so the nav
 *     stays the lighter member of the rounded-white family (Gestalt: same
 *     family, different weight). Layout (MEH-890 chunk 1 + MEH-896 chunk 2):
 *     compact centered pill at ~50px effective height — lead group
 *     [logo + links] · inter-group gap · action cluster. MEH-1072: pill
 *     geometry is now FIXED (end-cap px-6 since MEH-1103, was px-4;
 *     inter-group gap-8, lead-group
 *     intra-gap gap-9) at every scroll position — supersedes MEH-899's
 *     rest-wide→compact width switching (was px-11/gap-14/gap-11 at rest,
 *     snapping to px-4/gap-8/gap-9 at y=60) per Sapir 09/07 + NAV-01. Geometry
 *     is scroll-independent; only the SURFACE still varies (MEH-890/896/947
 *     branch below). Still not animated (gap/px stay out of the transition
 *     allowlist, MEH-732 guardrail).
 *
 * LOCKs: no shadow-lift on hover (MEH-638 — hover = color/bg shift only);
 * active link = MEH-896 chunk 2 soft green-tint chip (was the MEH-643 gold
 * underline). MEH-732 had superseded the MEH-638 "no glass" lock for the
 * pill; MEH-4161 restores it — no glass anywhere in the header. Transition
 * never animates backdrop-filter (background + shadow only).
 *
 * MEH-789 PR-B: the mobile hamburger + drawer were RETIRED — BottomNav
 * (PR-A) owns mobile navigation; its AccountSheet carries favorites /
 * settings / language / logout / the add-business entry. Mobile header
 * chrome is now logo + search only. Desktop nav is untouched.
 *
 * MEH-3200 (Sapir 12/12, phone screenshots: «המעטפת מסביב לנאבבר לא מוסיפה
 * כלום ונראית רע»): below md the floating pill is GONE. The bar is one flat,
 * edge-to-edge cream band with a hairline under it — the five-seed mark
 * (32px, no wordmark) at the start and the search field filling the rest —
 * the shape Airbnb, Wolt, Etsy and Amazon use on a phone: no card around
 * the header, a small brand mark, the search as the widest thing. The
 * shell <div> ([data-chrome-track]) lost the pill's 20px gutters and 16px
 * top gap; it keeps the page's 16px gutter and draws the hairline, and the
 * home page measures it (MEH-3080). From md up nothing changes: the full lockup, the
 * three-column bar (MEH-3080). The pill history in the notes below is
 * kept for context; the "pill" there is today's <nav> bar.
 */
export default function Header() {
  const { user, logout, loading: authLoading } = useAuth();
  // MEH-3880 (#6824): the SSR button must not promise a click before React can open the sheet.
  const searchReady = useHydrated();
  const t = useTranslations();
  // MEH-4321: the homepage trust strip is gone — its "personal introduction" claim was
  // no longer true. locale now only picks the /en login link below.
  const locale = useLocale();
  const pathname = useHistoryChromePath(usePathname());
  const fromHome = pathname === "/";
  // One search per screen: the page shows its own, so the header has none.
  const ownSearch = pageHasOwnSearch(pathname);
  // The admin panel is a management tool: no shopper search or cart in it.
  const inAdmin = pathname === "/admin" || Boolean(pathname?.startsWith("/admin/"));
  const noShopperSearch = ownSearch || inAdmin;
  // One mobile shell. Routes can supply search scope and optional actions,
  // never a second logo, pill shape or header geometry.
  const mobileToolbar = useHeaderDiscoveryToolbar(pathname ?? "/");
  // Every discovery page that hands the bar a city action shows the same
  // city button (MEH-3080, 66-discovery-city-parity): events, experiences and
  // group buys too, not only the business lists.
  // Decided by the path, not by the page's registration, so the server HTML
  // already holds the button and the search slot does not shrink when the
  // page hydrates (58 «same search slot», MEH-3080).
  const hasDiscoveryArea = fromHome || ["/producers", "/map", "/events", "/experiences", "/group-buys"].includes(pathname)
    || (pathname === "/rescue" && Boolean(mobileToolbar?.onLocation));
  // Events, experiences and group buys pick a city only (no delivery or
  // pickup), so the button is named the way their desktop row is.
  const cityOnlyArea = ["/events", "/experiences", "/group-buys"].includes(pathname);
  // Route-owned controls reserve their width even before their client lists register.
  const reserveFilter = ["/", "/producers", "/map", "/events", "/experiences", "/rescue"].includes(pathname);
  const {
    offerSearchKey,
    searchLabel,
    searchActionLabel,
    visibleSearchLabel,
    desktopSearchLabel,
    mobileSearchName,
    mobileSearchScope,
  } = headerSearchLabels(pathname, mobileToolbar, t, user);
  const intent = useIntentPrefetch(); // MEH-3628
  const inWorkArea = isWorkArea(pathname);
  // MEH-4821: beside the search on every phone page (HomeHero draws home's).
  // From md up it stays where no corner button floats: a business page, the
  // map and the favourites. Elsewhere the corner button is on.
  const askBusiness = mobileToolbar?.askBusiness;
  const showAssistant = askBusiness || (!inWorkArea && !fromHome);
  const assistantOnDesktop = !!askBusiness || assistantInHeaderOnly(pathname);
  // The two sides keep one width, so the search stays on the page's axis
  // (spec 76). On a business page the search gives way instead.
  const [logoSide, actionSide] = askBusiness ? [HEADER_SIDE, "md:min-w-max"]
    : assistantOnDesktop ? [HEADER_SIDE_WIDE, HEADER_SIDE_WIDE] : [HEADER_SIDE, HEADER_SIDE];
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef(null);
  const headerRef = useRef(null);

  // MEH-1202: publish the sticky header's LIVE-measured height as the
  // `--chrome-top` CSS var on :root, so downstream sticky chrome (the
  // /producer section tab bar) offsets off the real header height instead of a
  // hardcoded `top-[82px]`. Write-only — reads the header's own box and sets a
  // custom property; it changes NOTHING about the header's own rendering
  // (no state, no class, no layout). ResizeObserver covers the trust-strip
  // toggle, responsive pill height, and font-driven reflow. The header lives in
  // the root layout (never unmounts during SPA nav); disconnect on teardown.
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const publish = () =>
      document.documentElement.style.setProperty(
        "--chrome-top",
        `${Math.round(el.getBoundingClientRect().height)}px`,
      );
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // MEH-39: close the avatar dropdown when the user clicks outside it.
  useDismiss(userMenuOpen, [userMenuRef], () => setUserMenuOpen(false), { escape: false });

  // Close the avatar dropdown on route change so it doesn't look stuck
  // during the fade. (MEH-789 PR-B: the drawer's menuOpen reset left with it.)
  // Adjusted during render when the path changes, not in an effect
  // (react-hooks/set-state-in-effect).
  const [searchOpen, setSearchOpen] = useState(false);
  const homeSearchDraft = useRef(/** @type {string | undefined} */ (undefined));
  // The home draft is read when the sheet opens (an event), not during render.
  const [homeSearchSeed, setHomeSearchSeed] = useState(/** @type {string | undefined} */ (undefined));
  useEffect(() => {
    if (pathname === "/producers" && new URLSearchParams(window.location.search).get("focus") === "1") {
      // Old links keep working; they now open the shared search instead.
      const url = new URL(window.location.href);
      url.searchParams.delete("focus");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      // Let the query cleanup and layout subscriptions settle first.
      queueMicrotask(() => setSearchOpen(true));
    }
  }, [pathname]);
  const [menuPath, setMenuPath] = useState(pathname);
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setUserMenuOpen(false);
    // MEH-3080: a navigation (a search, a business, Back) closes the search
    // sheet, and coming back to the page does not reopen it.
    setSearchOpen(false);
  }

  // MEH-4059 (06/12): the header has NO scroll listener and no scroll state.
  // Until then the band was `transparent` on the home page while scrollY < 60
  // (MEH-29 / MEH-2414) and cream past it, committed with flushSync from a rAF
  // (MEH-3983). Two faults came from that one design, both in Sapir's 06/12
  // iPhone screenshots and recording:
  //  - between 0 and 60px the hero slid under the transparent band, then at
  //    60px the band turned cream in one frame and covered that strip of the
  //    hero: the hero's top edge "jumped";
  //  - after Back, `scrolled` was stale until the browser's scroll event
  //    arrived (later on iOS than on Chromium), so the band went missing for
  //    a few frames.
  // The band over the page background is the same colour as that background,
  // so at scrollY 0 nothing looks different with the band always on.
  // DO NOT bring back a scroll-driven surface here: what the header looks like
  // must not depend on JS having seen the latest scroll position.
  // MEH-3080 (Sapir 11/12, Airbnb): the header holds the site's one search.
  // A tap opens the same HeaderSearchSheet on every public route. On the list,
  // the route supplies a local commit so a search preserves active filters.
  const openSearch = (/** @type {HTMLElement | null} */ opener) => {
    // Focus the button first: the sheet returns focus to whatever held it at
    // open, and an iOS tap does not focus a button (it would be <body>).
    opener?.focus();
    setHomeSearchSeed(homeSearchDraft.current);
    setSearchOpen(true);
  };
  // Fetch the sheet's chunk once the browser is idle, so the first tap opens
  // it in the same task and iOS raises the keyboard on the focused field
  // (focus() outside the tap's task does not open it). No network then: a tap once online asks again.
  useEffect(() => {
    const load = () => void optionalChunk(async () => {
      const sheet = await import("@/components/HeaderSearchSheet");
      fetchedSearchSheet = sheet.default;
      return sheet;
    }, "HeaderSearchSheet preload")();
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(load, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(load, 2000);
    return () => window.clearTimeout(id);
  }, []);
  const openSearchFromKey = useEffectEvent(() => openSearch(null));
  const openSearchFromHome = useEffectEvent((opener) => openSearch(opener));
  useEffect(() => {
    if (!fromHome) return;
    const onHeroSearch = (event) => openSearchFromHome(event.detail);
    window.addEventListener("home:open-search", onHeroSearch);
    return () => window.removeEventListener("home:open-search", onHeroSearch);
  }, [fromHome]);
  // Press "/" outside an input to open search.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      // Not over another open modal (two focus traps on one page).
      if (document.querySelector('[aria-modal="true"]')) return;
      const tag = document.activeElement?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.isContentEditable) return;
      e.preventDefault();
      // The page's own field, where it has one (home opens the shared sheet).
      const own = noShopperSearch ? document.querySelector('main input[type="search"]') : null;
      if (own instanceof HTMLElement) own.focus();
      else if (!inAdmin) openSearchFromKey();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [noShopperSearch, inAdmin]);

  // MEH-907: the add-business CTA (and its MEH-669 producer/admin role-gate)
  // was removed from the Header — see the action-cluster comment below. The
  // server guard at auth.py:432 remains the authority for /register/producer.

  const isHomepage = pathname === "/";
  // MEH-732: hide the guest login link on /login (locale-stripped pathname).
  const isLoginPage = pathname === "/login";

  // MEH-900: same-route home click ("/" while already on "/") is a Next.js
  // Link no-op — no navigation event, no scroll-restore — so the logo and
  // «גלו» scroll to the top themselves.
  const handleHomeClick = () => {
    if (!isHomepage) return;
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  // The one city · search · «סינון» bar, the same on a phone and on a computer.
  const listBar = {
    showLocation: hasDiscoveryArea,
    locationLabel: mobileToolbar?.locationLabel,
    locationAriaName: t(cityOnlyArea ? "home.location.choose_locality" : "home.location.fulfillment_and_area"),
    onLocation: () => requestDiscoveryLocation(pathname ?? "/"),
    onSearch: (/** @type {HTMLElement} */ target) => openSearch(target),
    toolbar: mobileToolbar, reserveFilter,
  };

  return (
    <>
      <header
        // MEH-896: sticky lives on the pill <header> only. The trust strip
        // above is a normal-flow sibling so it scrolls away with the page.
        // MEH-890 chunk 2: the black hero scrim was REMOVED. The pill carries
        // its own solid surface (MEH-4161; it was glass before).
        // MEH-1109: z-[1050] (not 1000) — `sticky` + z-index makes this a
        // stacking context, so the UserMenu dropdown's own z-[1001] is capped
        // relative to the page at the header's level. At 1000 (== map
        // controls) the later-in-DOM "חפש באזור זה" pill won on tie-break and
        // covered the open dropdown (truncating "לוח הבקרה שלי"). 1050 sits
        // above map controls:1000 and below cookie:1100 — see the /map z-token
        // ledger in .claude/rules/rtl.md.
        // MEH-1251: pointer-events-none — the full-width sticky band was a
        // click-SHIELD over the transparent area beside the pill, swallowing
        // clicks on page content under it at the top of the viewport (reported:
        // the admin toolbar "פרטים חסרים" button was dead). It's set on the
        // <header> (not only the inner shell) because a pointer-events-none
        // child still lets its `auto` parent hit-test the click — so the shell
        // alone wouldn't pass clicks THROUGH to the page. The <nav> pill below
        // re-enables events (pointer-events-auto). pointer-events ONLY — no
        // visual/layout/z-index change (MEH-732/MEH-1072/MEH-1109 untouched).
        // History, MEH-1195: the shell got bg-background on inner pages only,
        // because page content scrolling under a transparent shell bled through
        // beside the pill. The home page was exempt until MEH-4059 (below).
        // MEH-4059 (06/12): the cream band is unconditional — every page, every
        // scroll position (history: MEH-2414 kept the home page transparent
        // under 60px; see the note above the effects for why that went).
        // No `transform` on this element. MEH-4161 added `transform-gpu` on a
        // guess ("not verified on an iPhone"); in Sapir's 06/12 recording the
        // whole header then went unpainted for ~9 frames at a route commit,
        // while the sticky chip row under it (no transform) and the fixed
        // BottomNav stayed drawn in the same frames. A plain sticky box is the
        // form that recording shows surviving, so the header is one too.
        // Inferred from one recording, not verified on an iPhone yet
        // (docs/RELEASE_CHECKLIST.md «סיכון שנותר»).
        data-discovery-chrome-route={pathname}
        data-home-search-header={fromHome ? "" : undefined}
        data-top-bar="always"
        className="floating-fade-top sticky top-0 z-header pointer-events-none bg-background"
      >
        {/* Nav-shell — centers the pill. When the strip rendered above already
            provided desktop top-padding, drop the pill's md+ top padding to
            avoid doubling (mobile + non-strip pages keep pt-4). */}
        {/* MEH-1251: pointer-events-none — this full-width wrapper is the click
            shield (inherits from the <header> too); the <nav> pill re-enables
            events. pointer-events only, no visual/layout change. */}
        <div
          ref={headerRef}
          data-chrome-track=""
          // Sapir 28/12: no hairline under the phone bar (it was drawn since
          // 12/12), as at the bottom bar. Its 1px stays, clear: 44 + 2×8 + 1 = 61px, the
          // first-paint offset the map and --chrome-top use. None from md.
          // inline-size: the bar row below asks how many rem the bar is wide
          // (no gutter from md, so the header's width). Here and not on the
          // <header>: containment there is what MEH-4059 keeps off it.
          className="relative flex flex-col items-center px-[16px] py-2 border-b border-transparent pointer-events-none md:border-b-0 md:px-0 md:pb-0 md:pt-0 [container-type:inline-size]"
        >
        <nav
          aria-label={t("nav.main_label")}
          className={[
            // MEH-890 chunk 1 (layout-only): the pill hugs its content and
            // centers (parent flex-col items-center) instead of spreading
            // edge-to-edge. Lead group (logo + links) and action cluster sit
            // together with the inter-group air gap — no central void.
            // Supersedes the MEH-732 w-full/max-w-[940px]/justify-between
            // spread (itself a replacement for the MEH-643 grid layout).
            // MEH-1072: the gap/px are FIXED (gap-8 px-6 since MEH-1103) — see the geometry
            // note below; pill stays w-auto. (MEH-899's state-dependent gap-14
            // at rest / gap-8 scrolled is retired per Sapir 09/07 + NAV-01.)
            // MOBILE-WIDTH FIX (Sapir direction A): on mobile the only pill
            // occupants are the logo + the search circle (nav links, UserMenu &
            // LoginAccount are all `md:`-gated), so `w-auto` hugged them into an
            // undersized pill. Below md the pill now spans the shell gutters
            // (`w-full`, still capped by max-w-[92vw]) with `justify-between` so
            // logo sits at the start and search at the end — a balanced app-bar
            // spread. This intentionally REVERSES MEH-890's mobile content-hug
            // for mobile ONLY. Desktop keeps `md:w-auto md:justify-normal` →
            // the MEH-890/MEH-1072 content-hug geometry is untouched at md+.
            // MEH-1251: pointer-events-auto re-enables events on the pill (and
            // all its descendants — logo, nav links, search, UserMenu + its
            // dropdown, which render inside this <nav> subtree) after the
            // <header>/shell shield set pointer-events-none. Everything
            // interactive in the header lives inside this <nav>.
            // MEH-2522: `md:flex-wrap` + row gap. At the default text size the
            // row fits and nothing wraps. With the reader's text at 150% on a
            // 768px tablet (200% at 1024) the action cluster no longer fits
            // in 92vw, and without wrap «הרשמה» was pushed off-screen. It now
            // drops to a second line inside the pill. md+ only: below md the
            // pill holds just the logo and the search circle, which shrink to
            // fit, and wrapping there split them onto two lines at 200%.
            "pointer-events-auto w-full justify-between flex items-center",
            "max-w-none",
            // MEH-3080 (Sapir 11/12, «כלום, כמו Wolt ו-Yelp»): from md the pill
            // becomes a full-width bar — three columns, logo · search · account,
            // the search in the centre column so it sits on the page's axis.
            // The side columns are 1fr each (never narrower than their
            // content), so the centre stays centred; the search column has
            // min 0 and gives way first when text is enlarged (MEH-2522).
            "md:grid md:grid-cols-[1fr_minmax(0,34rem)_1fr] md:grid-flow-row-dense md:gap-3 lg:gap-6 md:border-b",
            // MEH-732 guardrail: animate background + shadow (+ the ink/border
            // cross-fade for AA legibility over the hero) — NOT padding (no
            // layout reflow on scroll) and never backdrop-filter.
            "transition-[background-color,border-color,box-shadow,color] duration-base ease-quart motion-reduce:transition-none",
            // Pre-MEH-4161 the SURFACE branched on `transparent` (homepage hero,
            // scrollY>=60); now there is one surface. MEH-1072: the WIDTH (gap/px) no longer
            // switches on scroll (it was keyed off `!scrolled` pre-MEH-1072);
            // it is now FIXED — see the geometry note below.
            // MEH-4161: superseded — one solid surface for every page (see the
            // note below). MEH-947 history: surface was THREE-way. The homepage kept its
            // float-over-hero glass verbatim (at-rest /85, scrolled /60) — that
            // translucency is intentional there. INNER pages (!isHomepage) get a
            // SOLID cream pill instead: their content scrolls *under* the sticky
            // header, and a 60%-translucent glass let that content bleed through
            // (register wizard headings + the short_description 0/160 counter
            // were the reported victims — they read as "clipped behind the
            // header"). Opaque bg-background blocks the bleed-through; backdrop-
            // blur is dropped on this branch since nothing shows through to blur.
            // MEH-1103: py-0.5 → py-1.5 on the pill surface — grows
            // the pill toward the ~58px reach target. Padding is NOT animated
            // (stays out of the transition allowlist — MEH-732 guardrail).
            // MEH-4161: the homepage pill is now solid too (was /85 and /60
            // glass with backdrop-blur-md). On iOS Safari a backdrop-filter
            // inside this sticky header dropped the pill's logo, search and
            // tint for ~3 frames on Back while the blur kept painting (WebKit
            // bug 298709, seen in Sapir's 03/12 video). One surface for all.
            "md:bg-background border-border md:py-3",
            // MEH-1072: WIDTH is now FIXED geometry (gap-8, end-cap px-6 since MEH-1103) at every
            // scroll position — supersedes MEH-899 width switching per Sapir
            // 09/07 + NAV-01. The rest-wide→compact snap (gap-14/px-11 →
            // gap-8/px-4 at y=60) is retired; the pill reads at one consistent
            // compact size on every page, at rest and scrolled. Still NOT
            // animated — gap/px stay out of the transition allowlist above
            // (MEH-732 guardrail upheld). The surface is fixed too since
            // MEH-4161 (one solid pill on every page).
            // MEH-1103: end-cap padding px-4 → px-6 (still FIXED geometry, not
            // animated — the MEH-1072 frozen-geometry lock is preserved).
            // Only on the narrowest phones: the full search label needs
            // 42px at 320px, and a 32px inter-group gap left it only 23px.
            // This is a static viewport rule, never a scroll transition.
            // Sapir 26/12: from md the logo and the account sit on the edges of
            // the page column (max-w-7xl px-4), as they do on a phone. The bar
            // stayed full width with its own px-8 / px-12, so at 1440 the logo
            // was 48px outside the content, and further out on a wider screen.
            // /map has no column: the map fills the screen, and so does the bar.
            "gap-[8px] md:gap-8",
            pathname === "/map" ? "md:px-4" : "md:px-[max(1rem,calc((100%-80rem)/2+1rem))]",
          ].join(" ")}
        >
          {/* LOGO, and from md the page links beside it — start of the row
              (visual right in RTL), the grid's first column. */}
          <div className={`flex shrink-0 items-center ${logoSide} md:justify-self-start`}>
            <Link prefetch={false} href="/" {...intent("/")} onClick={handleHomeClick} className={`group logo-glow shrink-0 inline-flex items-center min-h-touch w-touch justify-center lg:w-auto ${FLOATING_PRESS}`} data-cursor-plain="" aria-label={t("nav.footer.brand_aria")}>
              {/* MEH-4419 (small delight 11): hover / keyboard focus lights the
                  seeds (.logo-glow, globals.css); data-cursor-plain keeps the
                  custom cursor dot small here so it does not cover the glow. */}
              {/* MEH-3412: the link carries the localized name (he «מהמקור — דף הבית»,
                  en «Mehamakor — Home page», same key as the Footer), so the
                  lockup is decorative. MEH-4380: the lockup follows the site
                  language — on /he the seeds + «מהמקור» in Rubik 800, live
                  text since MEH-3080; seeds + «Mehamakor» on /en. MEH-1103 size: 111×42. */}
              {/* MEH-3200 (Sapir 12/12): on a phone the five-seed mark alone,
                  32px — the 111×42 lockup took a third of the bar beside the
                  search. The mark is the logo (never recoloured: the light
                  set on cream, the on-dark set in dark mode); the link's
                  aria-label still names the brand. The full lockup from lg:
                  on a tablet the page links need its room (Sapir 31/12). */}
              <span className={`inline-flex items-center justify-center lg:hidden ${FLOATING_ICON}`} data-testid="header-home-mobile-symbol">
                <SeedMark size={32} className="theme-light-only" />
                <SeedMark size={32} variant="dark" className="theme-dark-only" />
              </span>
              <span className="hidden lg:inline-flex items-center" data-testid="header-logo-lockup">
                <LogoLockup locale={locale} width={111} height={42} />
              </span>
            </Link>
            <HeaderPageLinks user={user} pathname={pathname} />
          </div>

          {/* Desktop search (MEH-3080, Sapir 11/12: «לא מבינים שהחיפוש הוא
              משהו ממש חשוב», then «כלום, כמו Wolt ו-Yelp»): the site's only
              search entry, in the MIDDLE of the bar — the grid's centre
              column, so it sits on the page's axis whatever the two sides
              hold. A field with its label at the start and the brand's filled
              magnifier at the end (Airbnb's header search). It opens the same
              HeaderSearchSheet. */}
          {/* With enlarged text the box takes a row of its own under the logo and
              the account: squeezed between them its buttons lay over each other. */}
          <div className={`relative hidden min-w-0 items-center gap-2 md:flex ${hasDiscoveryArea && !noShopperSearch ? BAR_ROW_IF_BIG_TEXT : ""}`}>
          {/* On a list page and the map it is home's own bar, city · search ·
              «סינון» in one box (Sapir 26/12: one component on every page), so
              the page under it keeps only its categories. */}
          {hasDiscoveryArea && !noShopperSearch ? <>
            <DiscoverySearchBar wide className="w-full" {...listBar}
              locationTestId="header-bar-location"
              searchTestId="header-search"
              searchLabel={desktopSearchLabel}
              shortSearchLabel={assistantOnDesktop ? visibleSearchLabel : undefined}
              // With the short word in it, which a narrow bar shows instead.
              searchAriaLabel={mobileSearchName}
              filterTestId="header-filters-button" />
            {/* Where the page's «סינון» panel opens from lg up (FilterSheet). */}
            <div id={DISCOVERY_FILTER_ANCHOR_ID} className="absolute inset-x-0 bottom-0" />
          </> :
          <Pressable
            onClick={(e) => openSearch(e.currentTarget)}
            aria-label={searchActionLabel}
            aria-haspopup="dialog"
            // On a page with its own search (home, whose bar docks here, and
            // /help) this one keeps its box so the row does not move, but is
            // not painted or reachable.
            className={`flex ${DESKTOP_SEARCH_CLASS} ${noShopperSearch ? "invisible" : ""}`}
            aria-hidden={noShopperSearch || undefined}
            tabIndex={noShopperSearch ? -1 : undefined}
            disabled={!searchReady}
            data-testid="header-search"
          >
            <SearchPillContent label={desktopSearchLabel} iconEnd />
          </Pressable>}
          </div>

          {/* ACTION CLUSTER — end of the row (visual left in RTL). Below md it
              takes the rest of the row, for the search pill (MEH-3080). */}
          {/* Where the assistant joins it from md up, it is wider than the
              8rem the grid reserves: the column then takes the row's real width
              and the search gives way, or the button covers the search. */}
          <div className={`flex flex-1 md:flex-none ${actionSide} md:justify-self-end md:col-start-3 min-w-0 justify-end items-center gap-[8px] md:gap-3 max-md:isolate`}>
            {/* MEH-4315 (Sapir 04/12): the desktop language switch moved from
                this pill into the account menu (its own row, as on the phone
                sheet); a signed-out visitor switches from the footer link.
                MEH-1698 still holds: desktop is never without a switch —
                NavRegistryParity counts the menu row. */}

            {/* Mobile: the search field look (MEH-3080, Sapir 11/12, Airbnb's
                phone header): a labelled pill, not a bare magnifier, opening the
                full-screen search sheet. Nav lives in BottomNav (MEH-789 PR-A). */}
            {/* At 200% text (MEH-2522) rem widths double, so this row's
                gutters, gaps and icon boxes are in px (44px targets) and the
                area button is capped by the bar: in rem the filter button
                slid under the cart and out of a 375px screen. */}
            {/* One search bar on every page (Sapir 15/12): the same component
                sits under the title on home and docks into this row on scroll,
                so on home the header leaves it out (HomeHero renders it), as on
                every page with a search of its own (lib/page-search.js). */}
            {!noShopperSearch && (
              <DiscoverySearchBar className="md:hidden flex-1" {...listBar}
                locationTestId="header-discovery-location"
                searchTestId="header-search-mobile"
                searchLabel={visibleSearchLabel ?? t("nav.search_label")}
                twoLineLabel={isOwnerDashboardRoute(pathname)}
                searchAriaLabel={[mobileSearchName, mobileSearchScope].filter(Boolean).join(" · ")}
                searchContext={mobileSearchScope} />
            )}
            {/* On a phone the assistant and the cart are each a shape of their own, 8px from the
                search, as the cart beside the bottom bar's pill (Sapir 28/12). The
                filter belongs to the search, so it is inside that bar at every width. */}
            {/* Before the cart, so the cart keeps its place on a business page. */}
            {showAssistant && <AssistantButton askBusiness={askBusiness}
              className={assistantOnDesktop ? "" : "md:hidden"} />}
            {/* On a phone the owner's dashboard puts its «עוזרת» here, in the same
                place and shape (OwnerAssistant portals it in). */}
            <span id="header-owner-tools" className="contents" />
            {/* On a phone the bottom bar has the cart (MEH-4821); the header
                keeps it where there is no bar, such as a business page. The
                owner dashboard and the admin have no bar either, but there the
                phone shows the account, not a shopper's cart. On desktop the
                cart is always here and the account follows it. */}
            <HeaderCartLink className={cartLinkClass(pathname)} />
            {inWorkArea && <WorkAreaAccount user={user} authLoading={authLoading} logout={logout} />}
            {/* Phone admin: the panel's menu button is drawn here
                (AdminLayoutClient), so there is one bar and not two. */}
            {inAdmin && <div id="admin-header-slot" className="flex md:hidden" />}
            {user ? (
              <UserMenu
                user={user}
                logout={logout}
                open={userMenuOpen}
                setOpen={setUserMenuOpen}
                menuRef={userMenuRef}
              />
            ) : (
              // One guest entry, «כניסה», hidden on /login (MEH-732). /login
              // leads a new visitor on to /register (13/12, see LoginAccount).
              // While /auth/me is still answering, the button keeps its space
              // but is not painted: a signed-in visitor otherwise saw it for a
              // second and then the avatar (30/10).
              <span className={`contents ${authLoading ? "[&>*]:invisible" : ""}`}>
                {!isLoginPage && (
                  <LoginAccount
                    label={t("nav.login")}
                    // MEH-3026 (F2): signing in from a page returns her to it.
                    href={loginLinkFor(pathname, localePrefix(locale))}
                  />
                )}
              </span>
            )}

            {/* MEH-907: add-business CTA pill removed from the Header. The
                supply-side CTA still lives on the Homepage CTA section, the
                Footer panel, and the AccountSheet mobile entry — removing the
                global header pill frees the prime real-estate for the
                consumer's primary action ("magazine, not marketplace"). */}

          </div>
        </nav>
      </div>
    </header>
    {/* Rendered only once opened, so its chunk is not fetched on load. */}
    {searchOpen && (
      <SearchSheet open fromHome={fromHome} fromMap={pathname === "/map"} fromProducers={pathname === "/producers"}
        initialQuery={fromHome ? homeSearchSeed ?? mobileToolbar?.searchQuery : mobileToolbar?.searchQuery}
        onDraftChange={fromHome ? (query) => { homeSearchDraft.current = query; } : undefined}
        scopedSearch={mobileToolbar?.scopedSearch}
        scopeSearchLabel={offerSearchKey || isOwnerDashboardRoute(pathname) ? searchLabel : undefined}
        ownerTools={isOwnerDashboardRoute(pathname)}
        onSearch={mobileToolbar?.onSearch ? (query) => { mobileToolbar.onSearch?.(query); setSearchOpen(false); } : undefined}
        // The row sits in the search of the whole site, so it opens the chat
        // about the whole site, on a business page too.
        onAskAssistant={inWorkArea ? undefined : openSiteChat}
        onClose={() => setSearchOpen(false)} />
    )}
    </>
  );
}

/**
 * The guest's one account entry, «כניסה» (MEH-643 / MEH-732; since 13/12 an
 * outlined pill, and the header's only guest button). Hidden on /login (gated at
 * the call site via isLoginPage). Desktop only: on a phone the AccountSheet
 * owns the account entries.
 */
function LoginAccount({ label, href = "/login" }) {
  const intent = useIntentPrefetch(); // MEH-3628
  return (
    <Link prefetch={false}
      href={href}
      {...intent(href)}
      // MEH-215 journey C: locator for the header-discovery assertion. The
      // `hidden md:inline-flex` above is the whole point — this link exists on
      // desktop and NOT on mobile, and the spec asserts both halves rather
      // than only the one that happens to be present.
      data-testid="header-login-link"
      // 13/12 (Sapir's staging review, «למה הכניסה וההרשמה הם כפתורים
      // שונים?»): one guest button, «כניסה», one pill.
      // /login offers «הרשמה» to a new visitor, as Airbnb, Wolt and
      // Booking do with one «Log in or sign up» entry. Replaces MEH-1964's
      // separate «הרשמה» pill (MEH-3080 had made it the filled one).
      // MEH-4821: outlined, so the search button is the bar's one filled shape.
      className={buttonLook("outlined", "md").replace("inline-flex", "hidden shrink-0 whitespace-nowrap md:inline-flex")}
    >
      {label}
    </Link>
  );
}

/**
 * MEH-39 — Circular avatar button (34×34) with click-toggle dropdown.
 * Preserved verbatim by decision (MEH-643 design is silent on the
 * logged-in state). Dropdown: profile / settings / dashboard (producer) /
 * admin (admin) / logout.
 */
// MEH-2199: APG Menu Button keyboard layer. Until this ticket the ONLY keydown
// handler in this file was the "/" search shortcut, while the trigger declared
// aria-haspopup="menu" and the panel declared role="menu" — a widget announcing
// itself as a menu button and behaving like a div full of links.
//
// ArrowDown/ArrowUp, not ArrowLeft/ArrowRight: this menu is VERTICAL, and the
// house RTL contract mirrors the horizontal axis only (Lightbox.jsx:58). Up and
// down have no reading direction to follow.
const MENU_ARROW_DELTA = { ArrowDown: 1, ArrowUp: -1 };

// MEH-4358: the dropdown's focusable rows, links and the appearance radios.
const MENU_ITEM_SELECTOR = '[role="menuitem"], [role="menuitemradio"]';
// MEH-4315: one row shape for every UserMenu item — icon, then label; the
// ink is added per row (text-text / text-error), never in the base, so a
// later class cannot override the other (the MEH-4306 lesson).
const MENU_ROW =
  "flex items-center gap-3 w-full min-h-[40px] px-2 text-start text-sm font-medium rounded-md hover:bg-background transition-colors duration-fast ease-quart motion-reduce:transition-none focus-ring";

function UserMenu({ user, logout, open, setOpen, menuRef }) {
  const nameId = useId();
  const t = useTranslations();
  const ordersOn = useMyOrdersNavGate(user);

  // MEH-1226: align with the "profile = public page, settings = config"
  // pattern (LinkedIn / Airbnb). Producer menu leads with the dashboard,
  // then the profile row points at the PUBLIC business page (/producer/[id],
  // from user.producer_id — set together with role==="producer" at
  // auth.py:522-523); guarded so a producer without a linked id never
  // renders /producer/undefined. Non-producers have no public page, so the
  // profile row is dropped entirely — their menu is settings → logout.
  // Settings drops the ?tab param to land on the same /settings as the
  // mobile AccountSheet.
  //
  // MEH-1703 chunk 2: the role gating that used to be spelled out here as
  // `isProducer` / `isAdmin` ternaries now lives on the registry records as
  // `audience`, and `itemsForSurface` applies it. Both local booleans were
  // removed because those ternaries were their only readers. The producer-id
  // guard stays here — the registry records THAT the row needs a linked id
  // (`dataGate`), not whether this particular user has one.
  const items = orderedForSurface(
    "headerMenu",
    { signedIn: true, role: user.role },
    HEADER_MENU_ORDER,
  )
    .filter(
      ({ item }) =>
        item.dataGate !== "producer-id-present" || Boolean(user.producer_id),
    )
    // MEH-4503: an organizer has no /producer/<id> page (404); the dashboard
    // tab bar hides this row for her too (MEH-2460).
    .filter(({ item }) => item.id !== "producerPublicPage" || user.producer_kind !== "organizer")
    .filter(({ item }) => item.dataGate !== "orders-on" || ordersOn)
    .filter(({ item }) => item.dataGate !== "staff-of" || Boolean(user.staff_of))
    .map(({ item, surface }) => ({
      id: item.id, // MEH-4315: picks the row's icon
      // MEH-3024: an unapproved business's /producer/<id> is a real 404, so
      // its owner's «צפייה בדף» goes to the dashboard preview — the same rule
      // as DashboardLayoutClient (MEH-2916). producer_status rides /auth/me.
      href:
        item.id === "producerPublicPage" &&
        user.producer_status !== "approved"
          ? "/producer/dashboard/preview"
          : item.href.replace(":producerId", user.producer_id ?? ""),
      label: t(labelKeyFor(surface, user)), // MEH-3691
    }));

  // MEH-4315: the language row exists because the registry gives `language` a
  // headerMenu surface (its variant too), the same way the sheet reads it.
  const languageRow = itemsForSurface("headerMenu", { signedIn: true, role: user.role })
    .find(({ item }) => item.id === "language");
  const LogoutIcon = ACCOUNT_MENU_ICONS.logout;
  // MEH-4358: the appearance radios come after the language row in the tab order.
  const langRows = languageRow ? 1 : 0;

  // MEH-1310 (why the favorites row exists at all, preserved from the list this
  // replaced): desktop parity with the mobile AccountSheet, which links
  // /favorites via the SAME nav.favorites key. Without it /favorites was
  // orphaned on desktop, reachable only by typing the URL — the first of the
  // three incidents that motivated MEH-1703. MEH-4315: every row now carries
  // the same icon as on the phone sheet (components/account-menu-icons.js).

  // MEH-2199: the roving tab stop. Reset to the first item on every open, so a
  // reopened menu always starts at the top rather than wherever it was left.
  const [activeItem, setActiveItem] = useState(0);
  // Adjusted during render on the closed→open change, not in the focus effect
  // below (react-hooks/set-state-in-effect).
  const [seenOpen, setSeenOpen] = useState(open);
  if (seenOpen !== open) {
    setSeenOpen(open);
    if (open) setActiveItem(0);
  }
  // MEH-4358: the theme choice, kept in step with every picker on the page.
  const themeChoice = useThemeChoice() ?? "light";
  const triggerRef = useRef(null);
  const menuListRef = useRef(null);
  // Which end to land on when the menu opens by keyboard. Null when it was
  // opened by pointer, where APG says focus stays put.
  const openIntentRef = useRef(null);

  const menuItems = () =>
    Array.from(menuListRef.current?.querySelectorAll(MENU_ITEM_SELECTOR) ?? []);

  const focusItem = (i) => {
    const els = menuItems();
    if (!els.length) return;
    const clamped = (i + els.length) % els.length;
    els[clamped].focus();
    setActiveItem(clamped);
  };

  // The panel only exists after the open render, so the landing focus has to
  // wait for it. Keyed on `open` rather than done inline in the handler.
  useEffect(() => {
    if (!open) return;
    const intent = openIntentRef.current;
    openIntentRef.current = null;
    if (!intent) return;
    const els = menuItems();
    if (!els.length) return;
    const i = intent === "last" ? els.length - 1 : 0;
    els[i].focus();
    setActiveItem(i);
  }, [open]);

  const onTriggerKeyDown = (e) => {
    // Escape must work from the TRIGGER too, not only from inside the panel.
    // Opening by click leaves focus on the trigger, so the panel's handler never
    // sees the key and the menu would have been un-dismissable by keyboard from
    // the one state a mouse user lands in. Found in adversarial review, not by
    // a test — the test came after.
    if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
      return;
    }
    if (!Object.hasOwn(MENU_ARROW_DELTA, e.key)) return;
    e.preventDefault();
    const intent = e.key === "ArrowUp" ? "last" : "first";
    if (open) {
      // Already open and focus is still on the trigger — move straight in
      // rather than waiting for an effect that will not re-run.
      focusItem(intent === "last" ? -1 : 0);
      return;
    }
    openIntentRef.current = intent;
    setOpen(true);
  };

  const onMenuKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      // Escape is a DISMISSAL, never an action — and unlike a modal it is the
      // only close path that returns focus. Closing by clicking outside must
      // not yank focus back: the user is already on their way somewhere else.
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (e.key === "Tab") {
      // Tab leaves the menu, so the menu should not still be open behind it.
      // Focus is deliberately left alone — the browser is already moving it.
      setOpen(false);
      return;
    }
    const els = menuItems();
    const from = els.indexOf(e.target.closest?.(MENU_ITEM_SELECTOR));
    if (from === -1) return;
    let to;
    if (Object.hasOwn(MENU_ARROW_DELTA, e.key)) to = from + MENU_ARROW_DELTA[e.key];
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = els.length - 1;
    else return;
    e.preventDefault();
    focusItem(to);
  };

  return (
    // MEH-789: desktop-only — the bottom-pill account tab + AccountSheet own
    // mobile account, so the top-bar avatar is gated off mobile (was a
    // double account entry; matches the :47 docstring "logo + search only").
    <div ref={menuRef} className="relative hidden md:block">
      {/* MEH-4467: the button is named by this masked text, not by an
          aria-label: the session recorder masks text, and sends an aria-label
          as it is. Beside the button, so its own text stays the visible one. */}
      <span id={nameId} hidden data-clarity-mask="true">{t("account.menu.aria", { name: user.name })}</span>
      <Pressable
        type="button"
        ref={triggerRef}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onTriggerKeyDown}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-labelledby={nameId}
        className="w-[34px] h-[34px] rounded-full flex items-center justify-center focus-ring"
      >
        {/* MEH-3069: the shared circle (photo or one initial). */}
        <Avatar src={user.avatar_url} name={user.name} size={34} decorative />
      </Pressable>

      {open && (
        // MEH-4315 (Sapir 04/12): the same look as the phone AccountSheet —
        // name and photo on top, an icon on every row (one map,
        // components/account-menu-icons.js), «התנתקות» in red. The head sits
        // outside role="menu" so the menu holds only its items (APG).
        <div
          data-testid="user-menu-panel"
          className="absolute top-11 bg-surface-card border border-border rounded-xl shadow-lg p-2 z-user-menu"
          // MEH-4503: the avatar sits at the inline END of the header (the left in
          // Hebrew), so the panel hangs from that edge and opens into the page.
          // insetInlineStart hung it from the avatar's right edge, so it opened
          // to the left, 158–186px past the edge of the screen at 1280.
          style={{ minWidth: 240, insetInlineEnd: 0 }}
        >
          <div className="flex items-center gap-3 px-2 pt-1 pb-3 mb-1 border-b border-border">
            <span className="w-10 h-10 rounded-full overflow-hidden inline-flex items-center justify-center bg-green-50 border border-border text-primary shrink-0">
              <Avatar src={user.avatar_url} name={user.name} size={38} tone="none" decorative />
            </span>
            <div className="min-w-0">
              <p data-clarity-mask="true" className="font-bold text-base text-text m-0 truncate own-direction">{user.name}</p>
              <p className="text-xs text-fg-muted mt-0.5 m-0">{t("account.sheet.connected")}</p>
            </div>
          </div>
          {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- APG menu: the menu only routes arrow keys; each menuitem is the (roving) tab stop */}
          <div role="menu" ref={menuListRef} onKeyDown={onMenuKeyDown}>
            {items.map((item, i) => {
              const Icon = ACCOUNT_MENU_ICONS[item.id];
              return (
                <Link prefetch={false}
                  key={item.label}
                  role="menuitem"
                  // MEH-2199: roving tab stop — exactly one item is in the tab
                  // order, and it follows arrow focus.
                  tabIndex={i === activeItem ? 0 : -1}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className={MENU_ROW + " text-text"}
                >
                  <Icon size={20} weight="regular" className="text-primary shrink-0" aria-hidden="true" data-icon={item.id} />
                  {item.label}
                </Link>
              );
            })}
            {/* MEH-4315: the language row, the same as the phone sheet's
                (bare globe + «עברית / English»). A menu item like the rest. */}
            {languageRow && (
            <LanguageToggle
              variant={languageRow.surface.variant}
              role="menuitem"
              tabIndex={items.length === activeItem ? 0 : -1}
              // Focus goes back to the trigger, as on Escape — the focused row
              // unmounts with the menu and would leave focus on <body>.
              onAfterToggle={() => { setOpen(false); triggerRef.current?.focus(); }}
              className={MENU_ROW + " text-fg-muted [&>svg]:text-primary [&>svg]:shrink-0"}
            >
              <LanguageNames />
            </LanguageToggle>
            )}
            {/* MEH-4358: appearance, as menuitemradio items (a radiogroup is
                not allowed inside role="menu"). Sapir 10/12: the three bare
                text rows looked unfinished, so the desktop menu now shows
                what the phone sheet shows (MEH-4315: one look for both):
                a row with the half-circle icon, then the three page
                previews of ThemePicker side by side. */}
            <div className="h-px bg-border my-1" role="separator" />
            <div role="group" aria-label={t("appearance.label")}>
              <p className="flex items-center gap-3 w-full min-h-[40px] px-2 text-start text-sm font-medium text-fg-muted m-0 [&>svg]:text-primary [&>svg]:shrink-0" aria-hidden="true">
                <ThemeIcon />
                {t("appearance.label")}
              </p>
              <div className="grid grid-cols-3 gap-2 px-2 pb-2">
                {THEME_CHOICES.map((value, k) => (
                  <Pressable
                    key={value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={themeChoice === value}
                    data-choice={value}
                    tabIndex={items.length + langRows + k === activeItem ? 0 : -1}
                    onClick={() => applyThemeChoice(value)}
                    className={THEME_CARD_OPTION}
                  >
                    <ThemePreview mode={value} />
                    {t(`appearance.${value}`)}
                  </Pressable>
                ))}
              </div>
            </div>
            <div className="h-px bg-border my-1" role="separator" />
            <Pressable
              type="button"
              role="menuitem"
              tabIndex={items.length + langRows + THEME_CHOICES.length === activeItem ? 0 : -1}
              onClick={() => { setOpen(false); logout(); }}
              className={MENU_ROW + " text-error"}
            >
              <LogoutIcon size={20} weight="regular" className="text-error shrink-0" aria-hidden="true" data-icon="logout" />
              {t("account.menu.logout")}
            </Pressable>
          </div>
        </div>
      )}
    </div>
  );
}

// 48rem is the narrowest header (768px) at the normal text size, so only
// enlarged text gets here: 150% on a tablet, 200% on a computer up to 1535px.
// Spanning all three columns it can't fit beside the logo, so it flows to the
// next row; the account keeps column 3 of the first row by the grid's dense
// packing (no row or order placement, MEH-2747).
const BAR_ROW_IF_BIG_TEXT = "[@container_(max-width:47.9rem)]:col-span-full";

// MEH-3080: the header's search entry looks like a field (Airbnb's header
// pill): a bordered pill holding the brand's filled magnifier and the words
// «חפשו מוצר או בית עסק». aria-label repeats it, for md where only the circle shows.
// MEH-3080 (Sapir 11/12): the desktop field in the middle of the bar — wider
// and a touch taller than the phone pill, label start, magnifier end.
const DESKTOP_SEARCH_CLASS =
  "w-full min-w-0 items-center justify-between gap-3 h-12 rounded-full border border-border bg-surface shadow-sm " +
  "ps-5 pe-1.5 focus-ring text-fg hover:border-primary/40 transition-colors duration-fast ease-quart";
