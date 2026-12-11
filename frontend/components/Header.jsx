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
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-3628
// MEH-2850: every Link element in the site chrome carries prefetch={false}. The
// chrome is on screen on EVERY page, and since #4260 its targets (/, /about,
// /privacy, /login, /register) are static, so Next prefetches them IN FULL —
// their page JS plus the shared [locale] layout payload (~56 KB gz, mostly the
// messages the page already has). Measured 10/11: +121 KB JS on /map and
// +137 KB on /events after load, gone when only those prefetches are blocked.
// Navigation still works; it fetches on tap. Guarded by ChromePrefetchGuard.test.js.
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { useTranslations, useLocale } from "next-intl";
import LogoLockup from "@/components/brand/LogoLockup";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { ACCOUNT_MENU_ICONS } from "@/components/account-menu-icons"; // MEH-4315
import { useEventsNavGateState } from "@/lib/use-events-nav-gate";
import { useExperiencesNavGateState } from "@/lib/use-experiences-nav-gate";
import { HUB_GROUPS, hubLandingHref, isHubHref, isHubPath } from "@/lib/hub-landing";
import { useHubNavGateState } from "@/lib/use-hub-nav-gate";
import { useMyOrdersNavGate } from "@/lib/use-my-orders-nav-gate"; // MEH-3525
import { itemsForSurface, labelKeyFor } from "@/lib/nav-registry";
import LanguageToggle, { LanguageNames } from "@/components/LanguageToggle";
import Avatar from "@/components/ui/Avatar";
import Pressable from "@/components/ui/Pressable";
import dynamic from "next/dynamic";
// MEH-3080: the search sheet (HeroSearch + its suggestions) loads on first open.
const HeaderSearchSheet = dynamic(() => import("@/components/HeaderSearchSheet"), { ssr: false });

/**
 * MEH-1703 chunk 2 — ORDER stays here, identity comes from the registry.
 *
 * This is the chunk 0 finding made concrete: the Header renders
 * home → map → experiences → about while the BottomNav renders
 * home → map → about, so no single declaration order can describe both.
 * Deriving order from the registry would itself be a visual change. The
 * registry supplies each item's `href` and its per-surface `labelKey`; these
 * two arrays supply the sequence, and stay shell-local by design.
 *
 * An id listed here that the registry does not declare for this surface is
 * simply dropped — but it cannot go unnoticed, because
 * __tests__/NavRegistryParity.test.jsx compares the rendered link set against
 * the registry for every auth state.
 */
// MEH-3125: «הזדמנויות» sits right after «אירועים», before «אודות».
const HEADER_NAV_ORDER = ["home", "map", "whatsOn", "opportunities", "about"];
// MEH-3125: which hub group each gated link opens (lib/hub-landing.js).
const HUB_GROUP_BY_GATE = {
  "listing-supply": HUB_GROUPS.whatsOn,
  "opportunity-supply": HUB_GROUPS.opportunities,
};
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
 */
export default function Header() {
  const { user, logout, loading: authLoading } = useAuth();
  const t = useTranslations();
  // MEH-4321: the homepage trust strip is gone — its "personal introduction" claim was
  // no longer true. locale now only picks the /en login link below.
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const intent = useIntentPrefetch(); // MEH-3628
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
  useEffect(() => {
    if (!userMenuOpen) return;
    const onDocMouseDown = (e) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [userMenuOpen]);

  // Close the avatar dropdown on route change so it doesn't look stuck
  // during the fade. (MEH-789 PR-B: the drawer's menuOpen reset left with it.)
  // Adjusted during render when the path changes, not in an effect
  // (react-hooks/set-state-in-effect).
  const [searchOpen, setSearchOpen] = useState(false);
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
  // A tap opens HeaderSearchSheet; on /producers, which has its own field, it
  // focuses that field instead. The sheet is open only on the path it was
  // opened on: the path reset above closes it on any navigation.
  const onProducers = pathname === "/producers";
  const openSearch = (/** @type {HTMLElement | null} */ opener) => {
    if (onProducers) {
      router.push("/producers?focus=1");
      return;
    }
    // Focus the button first: the sheet returns focus to whatever held it at
    // open, and an iOS tap does not focus a button (it would be <body>).
    opener?.focus();
    setSearchOpen(true);
  };
  // Fetch the sheet's chunk once the browser is idle, so the first tap opens
  // it in the same task and iOS raises the keyboard on the focused field
  // (focus() outside the tap's task does not open it).
  useEffect(() => {
    const load = () => void import("@/components/HeaderSearchSheet");
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(load, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(load, 2000);
    return () => window.clearTimeout(id);
  }, []);
  const openSearchFromKey = useEffectEvent(() => openSearch(null));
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
      openSearchFromKey();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // MEH-907: the add-business CTA (and its MEH-669 producer/admin role-gate)
  // was removed from the Header — see the action-cluster comment below. The
  // server guard at auth.py:432 remains the authority for /register/producer.

  // MEH-643: navbar uses nav.explore (not nav.discover). MEH-732: both keys
  // de-masculinized to "גלו" (ADR-014 plural-voice for nav chrome) — nav.explore
  // here, nav.discover on the BottomNav home tab.
  // MEH-1918: the experiences link is data-gated — it joins the desktop nav
  // only once /experiences has real supply, and is absent (not disabled, not
  // greyed) below the threshold. Mirrors the existing items exactly; no
  // redesign, no count badge.
  // MEH-1703 chunk 2: the list is now DERIVED from lib/nav-registry rather than
  // written out here. Same four items, same order, same keys — `nav.explore`
  // still comes from the registry's `header` surface and `nav.discover` stays
  // the BottomNav's, which is exactly why the registry keeps a separate record
  // per surface instead of one canonical labelKey.
  // MEH-2859: «מה קורה» replaced «חוויות» and points at the hub, so its gate
  // widened with it — the link appears when ANY of the four date-bound types
  // has supply, not only experiences. Each hook owns one endpoint, starts from
  // the answer the server rendered (MEH-4060) and confirms it with its own
  // read; with neither, it fails closed, so the link is hidden rather than
  // offering an empty hub. The four reads are cached per session by the hooks.
  const events = useEventsNavGateState();
  const experiences = useExperiencesNavGateState();
  const groupBuys = useHubNavGateState("groupBuys");
  const rescue = useHubNavGateState("rescue");
  const showEvents = events.visible;
  const showExperiences = experiences.visible;
  const showGroupBuys = groupBuys.visible;
  const showRescue = rescue.visible;
  // MEH-3125: one gate per group — «אירועים» answers to events + experiences,
  // «הזדמנויות» to group buys + rescue bags.
  const supply = { events: showEvents, experiences: showExperiences, groupBuys: showGroupBuys, rescue: showRescue };
  const gateOpen = {
    "listing-supply": showEvents || showExperiences,
    "opportunity-supply": showGroupBuys || showRescue,
  };
  // MEH-3809: a gated link whose answer is still on its way holds its place
  // (invisible), so its late arrival does not wrap the row at 768 px and push
  // the whole page down 48 px (CLS 0.40 on every page, staging 25/11). A gate
  // that answers «no» drops the link as before.
  const gatePending = {
    "listing-supply": !gateOpen["listing-supply"] && !(events.settled && experiences.settled),
    "opportunity-supply": !gateOpen["opportunity-supply"] && !(groupBuys.settled && rescue.settled),
  };
  const NAV_ITEMS = orderedForSurface(
    "header",
    { signedIn: !!user, role: user?.role ?? null },
    HEADER_NAV_ORDER,
  )
    // The data gate stays here: the registry records THAT the item is gated on
    // supply, not what the current supply is.
    .filter(({ item }) => !(item.dataGate in HUB_GROUP_BY_GATE) || gateOpen[item.dataGate] || gatePending[item.dataGate])
    .map(({ item, surface }) => ({
      // Stable across a href change: the hub link's href can move after mount
      // as the four gates answer, and a key that moved with it would remount
      // the link and drop keyboard focus.
      id: item.id,
      // MEH-2975: the hub link lands on the first tab that has something in
      // it, not on an empty «אירועים» when the supply is elsewhere.
      href:
        item.dataGate in HUB_GROUP_BY_GATE
          ? hubLandingHref(supply, HUB_GROUP_BY_GATE[item.dataGate])
          : item.href,
      label: t(surface.labelKey),
      pending: !!gatePending[item.dataGate],
    }));

  const isHomepage = pathname === "/";
  // MEH-732: hide the guest login link on /login (locale-stripped pathname).
  const isLoginPage = pathname === "/login";
  // MEH-1964: same idea for the register link — no CTA pointing at the page
  // you are already on. Both /register (consumer) and /register/producer
  // count: the producer wizard opens from /register, so offering "הרשמה"
  // mid-wizard would send an owner back to the top of her own flow.
  // MEH-1971: segment boundary, not a string prefix. A bare
  // `startsWith("/register")` also matches a PRODUCER whose slug happens to
  // begin with those letters — `lib/slug.js` reserves the exact word
  // `register` (`RESERVED.has(s)`, not a prefix test), so `register-cafe` is a
  // legal slug and a legal `/[slug]` match. On that business's own page the
  // הרשמה link would silently vanish. Caught in review, before any such
  // business existed.
  const isRegisterPage =
    pathname === "/register" || (pathname || "").startsWith("/register/");

  const isActive = (href) => {
    if (!pathname) return false;
    if (href === "/") return pathname === "/";
    // MEH-2975: the hub link's href is whichever hub route has supply, and the
    // hub is four routes under one tab row — so it is current on all four, as
    // on the pill (BottomNav.jsx), not only on the one its href names.
    // MEH-3125: per group — on /rescue «הזדמנויות» is current, not «אירועים».
    for (const group of Object.values(HUB_GROUPS)) {
      if (isHubHref(href, group)) return isHubPath(pathname, group);
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  // MEH-900: same-route home click ("/" while already on "/") is a Next.js
  // Link no-op — no navigation event, no scroll-restore — so the logo and
  // «גלו» scroll to the top themselves.
  const handleHomeClick = () => {
    if (!isHomepage) return;
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  return (
    <>
      <header
        ref={headerRef}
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
        className="sticky top-0 z-header pointer-events-none bg-background"
      >
        {/* Nav-shell — centers the pill. When the strip rendered above already
            provided desktop top-padding, drop the pill's md+ top padding to
            avoid doubling (mobile + non-strip pages keep pt-4). */}
        {/* MEH-1251: pointer-events-none — this full-width wrapper is the click
            shield (inherits from the <header> too); the <nav> pill re-enables
            events. pointer-events only, no visual/layout change. */}
        <div
          className={[
            "relative flex flex-col items-center px-5 sm:px-6 pb-2 pointer-events-none",
            "pt-4",
          ].join(" ")}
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
            "pointer-events-auto w-full justify-between md:w-auto md:justify-normal max-w-[92vw] flex md:flex-wrap md:gap-y-1 items-center rounded-full border",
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
            "bg-background border-border shadow-lg py-1.5",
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
            "gap-8 px-6",
          ].join(" ")}
        >
          {/* LEAD GROUP — logo + nav links together. MEH-1072: the intra-group
              gap (logo ↔ links) is FIXED at gap-9 — supersedes MEH-899 width
              switching (was gap-11 at rest → gap-9 at y=60) per Sapir 09/07 +
              NAV-01. Fixed compact geometry, scroll-independent, matches the
              frozen end-cap/gap above. start of the row (visual right in RTL). */}
          {/* MEH-3125: five links (with «הזדמנויות») outgrow 92vw at 768px with
              150% text (and 1024 at 200%) — «אודות» landed at x -172. The lead
              group and the links wrap at md+, like the pill itself (MEH-2522),
              and the link gap is gap-6 below lg so 768 at 100% stays one row.
              lg+ geometry (gap-9) is unchanged. */}
          <div className="flex md:flex-wrap md:min-w-0 items-center gap-9 md:gap-y-1">
            <Link prefetch={false} href="/" {...intent("/")} onClick={handleHomeClick} className="logo-glow shrink-0 inline-flex items-center min-h-touch" data-cursor-plain="" aria-label={t("nav.footer.brand_aria")}>
              {/* MEH-4419 (small delight 11): hover / keyboard focus lights the
                  seeds (.logo-glow, globals.css); data-cursor-plain keeps the
                  custom cursor dot small here so it does not cover the glow. */}
              {/* MEH-3412: the link carries the localized name (he «מהמקור — דף הבית»,
                  en «Mehamakor — Home page», same key as the Footer), so the
                  lockup is decorative. MEH-4380: the lockup follows the site
                  language — Hebrew images on /he (light + MEH-4353 dark),
                  seeds + «Mehamakor» on /en. MEH-1103 size: 111×42. */}
              <LogoLockup locale={locale} width={111} height={42} priority />
            </Link>

            {/* NAV LINKS — desktop only, part of the lead group. */}
            <div className="hidden md:flex md:flex-wrap items-center gap-x-6 lg:gap-x-9 gap-y-1">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.id}
                  href={item.href}
                  label={item.label}
                  pending={item.pending}
                  active={isActive(item.href)}
                  // MEH-900: only the home item needs the same-route scroll-reset.
                  onClick={item.href === "/" ? handleHomeClick : undefined}
                />
              ))}
            </div>
          </div>

          {/* ACTION CLUSTER — end of the row (visual left in RTL). Below md it
              takes the rest of the row, for the search pill (MEH-3080). */}
          <div className="flex flex-1 md:flex-none min-w-0 justify-end items-center gap-1.5 md:gap-2">
            {/* Desktop search (MEH-3080, Sapir 11/12: «לא מבינים שהחיפוש הוא
                משהו ממש חשוב»): the site's only search entry, so it reads as a
                field, not a quiet icon — the same pill as the phone, with the
                brand's filled magnifier (Airbnb's header search). It opens the
                same HeaderSearchSheet. At md, where the nav is tight, the pill
                keeps only its green circle. */}
            <Pressable
              onClick={(e) => openSearch(e.currentTarget)}
              aria-label={t("home.search.sr_label")}
              aria-haspopup={onProducers ? undefined : "dialog"}
              className={`hidden md:flex ${SEARCH_PILL_CLASS} lg:w-64`}
              data-testid="header-search"
            >
              <SearchPillContent label={t("home.search.sr_label")} labelClassName="hidden lg:block" />
            </Pressable>
            {/* MEH-4315 (Sapir 04/12): the desktop language switch moved from
                this pill into the account menu (its own row, as on the phone
                sheet); a signed-out visitor switches from the footer link.
                MEH-1698 still holds: desktop is never without a switch —
                NavRegistryParity counts the menu row. */}

            {user ? (
              <UserMenu
                user={user}
                logout={logout}
                open={userMenuOpen}
                setOpen={setUserMenuOpen}
                menuRef={userMenuRef}
              />
            ) : (
              // MEH-732: quiet text link, hidden on /login.
              // MEH-1964: registration now has a header entry too. Before this
              // there was NO path to /register from any chrome — a visitor
              // reached it only through /login or by typing the URL, which is
              // the one thing a marketplace header must never do (Baymard:
              // the primary signup action stays reachable from every page).
              // Deliberately a quiet text link and NOT a pill: MEH-907 removed
              // the header CTA pill on purpose to leave search as the single
              // bold action, and that decision stands — this restores
              // reachability without re-opening the real estate it freed.
              // While /auth/me is still answering, the links keep their space
              // but are not painted: a signed-in visitor otherwise saw
              // «התחברות · הרשמה» for a second and then the avatar (30/10).
              <span className={`contents ${authLoading ? "[&>*]:invisible" : ""}`}>
                {!isLoginPage && (
                  <LoginAccount
                    label={t("nav.login")}
                    // MEH-3026 (F2): signing in from a page returns her to it.
                    href={loginLinkFor(pathname, locale === "en" ? "/en" : "")}
                  />
                )}
                {!isRegisterPage && (
                  <RegisterAccount label={t("nav.register")} />
                )}
              </span>
            )}

            {/* MEH-907: add-business CTA pill removed from the Header. The
                supply-side CTA still lives on the Homepage CTA section, the
                Footer panel, and the AccountSheet mobile entry — removing the
                global header pill frees the prime real-estate for the
                consumer's primary action ("magazine, not marketplace"). */}

            {/* Mobile: the search field look (MEH-3080, Sapir 11/12, Airbnb's
                phone header): a labelled pill, not a bare magnifier, opening the
                full-screen search sheet. Nav lives in BottomNav (MEH-789 PR-A). */}
            <Pressable
              onClick={(e) => openSearch(e.currentTarget)}
              aria-label={t("home.search.sr_label")}
              aria-haspopup={onProducers ? undefined : "dialog"}
              className={`md:hidden flex flex-1 ${SEARCH_PILL_CLASS}`}
              data-testid="header-search-mobile"
            >
              <SearchPillContent label={t("nav.search_label")} />
            </Pressable>
          </div>
        </nav>
      </div>
    </header>
    {/* Rendered only once opened, so its chunk is not fetched on load. */}
    {searchOpen && (
      <HeaderSearchSheet open onClose={() => setSearchOpen(false)} />
    )}
    </>
  );
}

/**
 * Nav link — MEH-896 chunk 2 soft active-chip (replaces the MEH-643 gold
 * underline). Polish: tint NEUTRALIZED — bg-text/[0.07] (warm grey) instead of
 * the original bg-primary/10 so the active chip no longer reads as a sibling
 * to the green CTA. Text stays text-primary + font-semibold (two cues —
 * shape + color, AA preserved on both /85 at-rest and /60 scrolled glass).
 * Inactive = plain text-text with primary-ink hover. min-h-touch keeps each
 * link a ≥44px tap target independent of the slim pill chrome (~50px) around it.
 */
function NavLink({ href, label, active, onClick, pending = false }) {
  // MEH-3628: load the page from the first touch / hover (Sapir 21/11).
  const intent = useIntentPrefetch();
  // MEH-3809: a link whose gate has not answered yet only holds its place —
  // `invisible` keeps it out of the tab order and the accessibility tree.
  if (pending) {
    return (
      <span aria-hidden="true" data-testid="nav-link-pending" className={`invisible inline-flex items-center min-h-touch px-3 text-base ${active ? "font-semibold" : "font-medium"}`}>
        {label}
      </span>
    );
  }
  return (
    <Link prefetch={false}
      href={href}
      {...(active ? {} : intent(href))}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={[
        "inline-flex items-center min-h-touch px-3 rounded-full text-base transition-colors duration-fast ease-quart focus-ring",
        active
          // MEH-896 polish: neutral warm tint (text-token at 7%) instead of
          // green so the active chip no longer echoes the green CTA. Text
          // stays primary + semibold (two cues — shape + color, AA preserved).
          ? "bg-text/[0.07] text-primary font-semibold"
          : "text-text font-medium hover:text-primary",
      ].join(" ")}
    >
      {label}
    </Link>
  );
}

/**
 * MEH-643/MEH-732 — quiet "כניסה לחשבון" account link (guests). MEH-732
 * dropped the border → no fill, no border (search is the one bold action);
 * hover = ink shift only. Hidden on /login (gated at the call site via
 * isLoginPage). MEH-890 chunk 2: ink is now always primary — the pill is glass
 * in every state, so the surface-aware on-dark branch + over-hero shadow were
 * dropped. Quiet text link (no fill, no border); hover = ink shift only.
 */
function LoginAccount({ label, href = "/login" }) {
  return (
    <Link prefetch={false}
      href={href}
      // MEH-215 journey C: locator for the header-discovery assertion. The
      // `hidden md:inline-flex` above is the whole point — this link exists on
      // desktop and NOT on mobile, and the spec asserts both halves rather
      // than only the one that happens to be present.
      data-testid="header-login-link"
      className="hidden md:inline-flex items-center justify-center min-h-touch px-2 rounded-full text-base font-medium transition-colors duration-fast ease-quart focus-ring text-primary hover:text-primary-dark"
    >
      {label}
    </Link>
  );
}

/**
 * MEH-1964 — quiet "הרשמה" link for guests, the twin of LoginAccount above.
 * Same geometry and the same quiet treatment (no fill, no border, ink shift on
 * hover) so the pair reads as one unit rather than as a CTA competing with
 * search. Hidden on /register* (gated at the call site via isRegisterPage).
 * Desktop-only, matching LoginAccount: on mobile the AccountSheet owns the
 * account entries and the BottomNav owns navigation.
 */
function RegisterAccount({ label }) {
  return (
    <Link prefetch={false}
      href="/register"
      data-testid="header-register-link"
      className="hidden md:inline-flex items-center justify-center min-h-touch px-2 rounded-full text-base font-medium transition-colors duration-fast ease-quart focus-ring text-primary hover:text-primary-dark"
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
      <Pressable
        type="button"
        ref={triggerRef}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onTriggerKeyDown}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("account.menu.aria", { name: user.name })}
        className="w-[34px] h-[34px] rounded-full flex items-center justify-center focus-ring"
      >
        {/* MEH-3069: the shared circle (photo or one initial). */}
        <Avatar src={user.avatar_url} name={user.name} size={34} />
      </Pressable>

      {open && (
        // MEH-4315 (Sapir 04/12): the same look as the phone AccountSheet —
        // name and photo on top, an icon on every row (one map,
        // components/account-menu-icons.js), «התנתקות» in red. The head sits
        // outside role="menu" so the menu holds only its items (APG).
        <div
          data-testid="user-menu-panel"
          className="absolute top-11 bg-surface-card border border-border rounded-xl shadow-lg p-2 z-user-menu"
          style={{ minWidth: 240, insetInlineStart: 0 }}
        >
          <div className="flex items-center gap-3 px-2 pt-1 pb-3 mb-1 border-b border-border">
            <span className="w-10 h-10 rounded-full overflow-hidden inline-flex items-center justify-center bg-green-50 border border-border text-primary shrink-0">
              <Avatar src={user.avatar_url} name={user.name} size={38} tone="none" decorative />
            </span>
            <div className="min-w-0">
              <p className="font-bold text-base text-text m-0 truncate">{user.name}</p>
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

// MEH-3080: the header's search entry looks like a field (Airbnb's header
// pill): a bordered pill holding the brand's filled magnifier and the words
// «חיפוש בתי עסק וערים». aria-label repeats it, for md where only the circle shows.
const SEARCH_PILL_CLASS =
  "min-w-0 items-center gap-2 h-11 rounded-full border border-border bg-surface shadow-sm " +
  "ps-1.5 pe-4 md:pe-1.5 lg:pe-4 focus-ring text-fg hover:border-primary/40 transition-colors duration-fast ease-quart";

/** @param {{ label: string, labelClassName?: string }} props */
function SearchPillContent({ label, labelClassName = "" }) {
  return (
    <>
      <span
        className="shrink-0 flex items-center justify-center w-8 h-8 rounded-full bg-action-primary text-white"
        aria-hidden="true"
      >
        <MagnifyingGlass size={18} weight="bold" />
      </span>
      <span className={`truncate text-base font-semibold ${labelClassName}`}>{label}</span>
    </>
  );
}
