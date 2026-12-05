// @ts-check
"use client";

// MEH-731: locale-stripping usePathname (returns "/" on /he and /en) so the
// home-tab match fires on the localized homepage. next/navigation's is
// locale-prefixed (/he) and left the home tab permanently unhighlighted.
// MEH-2578: Link from here too — next/link dropped the /en prefix.
import { Link, usePathname } from "@/i18n/navigation";
// MEH-2850: every Link element in the site chrome carries prefetch={false}. The
// chrome is on screen on EVERY page, and since #4260 its targets (/, /about,
// /privacy, /login, /register) are static, so Next prefetches them IN FULL —
// their page JS plus the shared [locale] layout payload (~56 KB gz, mostly the
// messages the page already has). Measured 10/11: +121 KB JS on /map and
// +137 KB on /events after load, gone when only those prefetches are blocked.
// Navigation still works; it fetches on tap. Guarded by ChromePrefetchGuard.test.js.
// MEH-1202: gate BottomNav OFF the producer detail page (shared route helper).
import { isProducerDetail } from "@/lib/producer-route";
import { isRegisterRoute } from "@/lib/register-route"; // MEH-2927
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { LazyMotion, m } from "framer-motion";
import { Basket, Compass, MapTrifold, Flower, CalendarBlank, User } from "@phosphor-icons/react";
import { useAuth } from "@/lib/auth-context";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-3628
import { useTranslations } from "next-intl";
import AccountSheet from "@/components/AccountSheet";
import { itemsForSurface } from "@/lib/nav-registry";
import { useEventsNavGate } from "@/lib/use-events-nav-gate";
import { useExperiencesNavGate } from "@/lib/use-experiences-nav-gate";
import { HUB_GROUPS, hubLandingHref, isHubHref, isHubPath } from "@/lib/hub-landing";
import { useHubNavGate } from "@/lib/use-hub-nav-gate";
import Avatar from "@/components/ui/Avatar";

// MEH-4277: the animation features load after the page, not with it. The
// indicator draws in place at once (initial={false}) and springs from the
// first tab change on. LazyMotion calls this from a mount effect, which runs
// at hydration, before `load` on a phone; so it waits for `load` and an idle
// moment first (the same wait as lib/use-google-sign-in.js). A tab change
// before then is replayed once the features arrive.
const IDLE_TIMEOUT_MS = 3000;
const afterPageLoad = () =>
  new Promise((resolve) => {
    const idle = () =>
      "requestIdleCallback" in window
        ? window.requestIdleCallback(() => resolve(undefined), { timeout: IDLE_TIMEOUT_MS })
        : setTimeout(resolve, 0);
    if (document.readyState === "complete") idle();
    else window.addEventListener("load", idle, { once: true });
  });
const loadMotionFeatures = () =>
  afterPageLoad()
    .then(() => import("@/lib/motion-features"))
    .then((mod) => mod.default);

// MEH-2359 / MEH-2431: subtrees with their own nav, where the pill never
// renders. Shared by the render gates and the clearance publish (MEH-2490).
const isAdminRoute = (p) => p === "/admin" || (p || "").startsWith("/admin/");
// MEH-2490: what those routes publish instead of removing the var.
const NO_PILL_CLEARANCE = "calc(env(safe-area-inset-bottom, 0px) + 12px)";
const isOwnerDashboardRoute = (p) =>
  p === "/producer/dashboard" || (p || "").startsWith("/producer/dashboard/");
// MEH-2927 (pilot B3c): the registration flow. Same shape as the two above —
// a surface whose own primary action sits where this pill floats. Imported
// rather than redeclared: InstallPrompt gates on the same fact, and two
// copies of one predicate is the Smell #1 shape (workflow.md). Same reason
// `isProducerDetail` is imported above.

/**
 * Mobile bottom nav — MEH-789 (Phase 6 "Cream Signature" port).
 *
 * Replaces the MEH-20 full-width bottom bar with the signature floating cream
 * pill: 4 DESTINATIONS (גלו · מפה · אודות · חשבון), zero actions. MEH-2965:
 * the third is «אירועים» → /events while any date-bound listing exists. MEH-843:
 * the per-tab solid-green highlight became a green-tint indicator across the 3
 * route tabs + Phosphor fill-on-active + 10.5px DM Sans labels. MEH-852: the
 * indicator is now a SINGLE nav-level capsule that measures the active tab's
 * rect and animates left+width with a DIRECTIONAL liquid-stretch (leading edge
 * springs snappier than width → it elongates along the travel path, then
 * settles; per ADR-023). The active dot was removed — tint + green ink + filled
 * icon already identify the active tab. The account tab mirrors the same quiet
 * tint statically (not on the indicator track — it isn't a route).
 *
 * The account tab is NOT a route — it toggles the light AccountSheet
 * (favorites / settings / language / logout + the quiet "יש לך בית עסק?"
 * entry, MEH-669-gated). Avatar replaces the icon when logged in. md:hidden —
 * desktop keeps the single refined top bar (no bottom nav).
 *
 * Transitional: the legacy hamburger drawer still lives in Header.jsx until
 * the Header minimal-top PR (MEH-789 PR-B), so secondary items are briefly
 * reachable from both. MEH-1014: the pill no longer hides on scroll — it
 * MINIMIZES (labels collapse, icons stay, height 56→48px) and never leaves the
 * screen. rAF + asymmetric hysteresis (down 24px → compact, up 8px → expand) +
 * a scroll clamp kill the iOS rubber-band flicker the old hide-on-scroll had.
 */
// MEH-1014: tunable minimize thresholds (Sapir may tune after QA).
const HIDE_DELTA = 24; // accumulated downward px before compacting
const REVEAL_DELTA = 8; // accumulated upward px before expanding
const TOP_THRESHOLD = 60; // scrollY under this → always expanded

// MEH-1703 chunk 3: the pill's destination sequence. Order lives HERE and not
// in the registry because it genuinely differs per shell — the Header renders
// home/map/whatsOn/about, this pill renders home/map/(whatsOn|about), and no single
// declaration order describes both (the chunk-0 finding; see the SHAPE NOTE in
// lib/nav-registry.js). The registry supplies identity — which items exist,
// their hrefs and their i18n keys — and this array supplies sequence.
//
// MEH-2965 (Sapir 12/11): the third slot is ONE slot with two tenants. While
// any of the four date-bound types has supply it is «אירועים» → the hub;
// otherwise it is «אודות», as before. Both ids are listed and the registry's
// `dataGate` / `yieldsTo` pair (resolved in the component) decides which one
// renders, so the pill never offers an empty hub.
//
// MEH-3125 (Sapir 14/11): «הזדמנויות» (group buys + rescue bags) is a fifth
// tab of its own, present only while its group has supply. With both groups
// in supply the pill is גלו · מפה · אירועים · הזדמנויות · חשבון — the
// Apple / Material cap of five.
const BOTTOM_NAV_ORDER = ["home", "map", "whatsOn", "about", "opportunities"];
// Icons stay shell-local for the same reason: the pill's 22px Phosphor set is
// a rendering decision, not an identity one, and the Header uses none of them.
const BOTTOM_NAV_ICONS = {
  home: Compass,
  map: MapTrifold,
  whatsOn: CalendarBlank,
  about: Flower,
  opportunities: Basket,
};
// MEH-3125: which hub group each gated pill tab opens (lib/hub-landing.js).
const HUB_GROUP_BY_GATE = {
  "listing-supply": HUB_GROUPS.whatsOn,
  "opportunity-supply": HUB_GROUPS.opportunities,
};
// MEH-2965 / MEH-3125: each hub tab is current on every route of its own
// group (isHubPath — segment boundary, so `/eventsx` is not the hub).

export default function BottomNav() {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const intent = useIntentPrefetch(); // MEH-3628
  const t = useTranslations();
  const [sheetOpen, setSheetOpen] = useState(false);
  // Stable identity so AccountSheet's focus effect (deps [open, onClose]) runs
  // only on open-state transitions — an inline arrow would re-fire it on every
  // re-render while the sheet is open and bounce keyboard focus.
  const closeSheet = useCallback(() => setSheetOpen(false), []);

  // MEH-1014: minimize-on-scroll-down / expand-on-scroll-up for the floating
  // pill. `compact` collapses labels + shrinks height; the pill never slides
  // off. rAF/last-Y refs mirror Header.jsx:57-64; the two accumulator refs
  // hold directional distance for the asymmetric hysteresis.
  const [compact, setCompact] = useState(false);
  // MEH-3987: read by the scroll listener below. A layout effect, so the
  // listener knows the new route before the first scroll event on it.
  const pillShownRef = useRef(true);
  useLayoutEffect(() => {
    pillShownRef.current = !isProducerDetail(pathname);
  }, [pathname]);
  const rafRef = useRef(null);
  const lastYRef = useRef(0);
  const downAccRef = useRef(0);
  const upAccRef = useRef(0);

  // MEH-1014: rAF-throttled scroll listener, mirrored inline from
  // Header.jsx:91-116 (MEH-29/734) — an intentional copy.
  //
  // MEH-1703 removed the deferral that used to sit here ("a shared hook
  // extraction is a separate ticket; do NOT DRY this against Header"). That
  // pointer is spent: MEH-1703 WAS the separate ticket, and it landed — but
  // it unified nav ITEMS (lib/nav-registry.js), not scroll behaviour. So the
  // duplication below is still deliberate and still un-unified; what is gone
  // is the promise that some future ticket would address it. Anyone extracting
  // a shared scroll hook is opening new scope, not completing MEH-1703's.
  //
  // Clamp kills iOS rubber-band overscroll (negative y / y past the max
  // producing phantom deltas); asymmetric accumulators give minimize a
  // longer runway (24px) than expand (8px) so it settles instead of
  // flickering. Sheet-open guard is applied at render (compact && !sheetOpen),
  // so this listener stays pure and stable ([] deps).
  useEffect(() => {
    const clampY = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      return Math.max(0, Math.min(window.scrollY, max));
    };
    const onScroll = () => {
      // MEH-3987: while the pill is off (a business page) the scroll belongs
      // to another screen. Reading it expanded the pill and moved last-Y, so
      // on Back the list came back with the pill open and it closed again a
      // frame later, with the restored scroll read as one long scroll down.
      if (!pillShownRef.current) return;
      if (rafRef.current) return;
      rafRef.current = window.requestAnimationFrame(() => {
        const y = clampY();
        const dy = y - lastYRef.current;
        if (y < TOP_THRESHOLD) {
          // Near the top → always expanded; reset both accumulators.
          downAccRef.current = 0;
          upAccRef.current = 0;
          setCompact(false);
        } else if (dy > 0) {
          // Downward: a direction change resets the opposite (up) accumulator.
          upAccRef.current = 0;
          downAccRef.current += dy;
          if (downAccRef.current >= HIDE_DELTA) setCompact(true);
        } else if (dy < 0) {
          // Upward: a direction change resets the opposite (down) accumulator.
          downAccRef.current = 0;
          upAccRef.current += -dy;
          if (upAccRef.current >= REVEAL_DELTA) setCompact(false);
        }
        lastYRef.current = y;
        rafRef.current = null;
      });
    };
    // Seed last-Y with the restored (clamped) offset so a reload / back-forward
    // at a scrolled position isn't read as a downward delta (mirrors MEH-734).
    lastYRef.current = clampY();
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      // MEH-3983: a cancelled frame must not block the next mount's listener
      // (`if (rafRef.current) return` above), as it did under StrictMode.
      rafRef.current = null;
    };
  }, []);

  // MEH-1014: focus within the nav forces expansion (mirrors the MEH-734
  // focus guard removed from Header in MEH-884) so keyboard/AT users never
  // land on a collapsed label. Reset the down accumulator so the next small
  // scroll-down doesn't immediately re-compact under their focus.
  const expandOnFocus = useCallback(() => {
    downAccRef.current = 0;
    setCompact(false);
  }, []);

  // MEH-1703 chunk 3: the registry answers which items this surface offers for
  // the current audience. MEH-669's "hide the business entry from producers and
  // admins" gate moved WITH the row it gates — it is audience "consumer" on the
  // registry's registerProducer record, read by AccountSheet itself, so the
  // `isProducer`/`isAdmin`/`showAddBusinessCta` locals and the `showBiz` prop
  // are gone. (auth.py:432 is still the server authority; this was always
  // defense-in-depth.)
  const navState = { signedIn: !!user, role: user?.role ?? null };
  const byId = new Map(
    itemsForSurface("bottomNav", navState).map((entry) => [entry.item.id, entry]),
  );

  // MEH-2965: the same four reads the Header makes for its «מה קורה» link
  // (Header.jsx, MEH-2859). Each hook owns one endpoint, shares one request
  // with every other consumer on the page, caches the answer per session and
  // starts from the answer the server rendered (MEH-4060), so on a hard load
  // the slot is right from the first frame. Only when the server had no answer
  // do they start false and fail closed: the slot paints «אודות» first and
  // swaps once the browser's read lands, rather than offering an empty hub.
  const showEvents = useEventsNavGate();
  const showExperiences = useExperiencesNavGate();
  const showGroupBuys = useHubNavGate("groupBuys");
  const showRescue = useHubNavGate("rescue");
  // MEH-3125: one gate per group. «אירועים» (and the «אודות» it displaces)
  // answers to events + experiences only; «הזדמנויות» to the other two.
  const supply = { events: showEvents, experiences: showExperiences, groupBuys: showGroupBuys, rescue: showRescue };
  const gateOpen = {
    "listing-supply": showEvents || showExperiences,
    "opportunity-supply": showGroupBuys || showRescue,
  };

  const isActive = (href) => {
    const path = pathname || "/";
    if (href === "/") return path === "/";
    // MEH-2975: the hub tab's href is whichever hub route has supply, so the
    // test is "is this a hub href", not "is this /events". MEH-3125: and only
    // its own group's routes — on /rescue «הזדמנויות» is current, not «אירועים».
    for (const group of Object.values(HUB_GROUPS)) {
      if (isHubHref(href, group)) return isHubPath(path, group);
    }
    return path.startsWith(href);
  };

  // 3 destination links + the account tab (rendered separately — it toggles
  // the sheet instead of navigating). Identity from the registry, sequence
  // from BOTTOM_NAV_ORDER, icons from BOTTOM_NAV_ICONS.
  //
  // `nav.discover` (not the Header's `nav.explore`) still labels home here —
  // the registry keeps a separate record per surface precisely so this stays
  // true. Both render "גלו" in he.json, so a fused key would have been
  // invisible in Hebrew and wrong on /en (nav-registry.js:107-109).
  const destinations = BOTTOM_NAV_ORDER.map((id) => byId.get(id))
    .filter(Boolean)
    // The data gate stays here, as in the Header: the registry records THAT an
    // item is gated on supply (`dataGate`) or gives its slot up to one that is
    // (`yieldsTo`), not what the current supply is.
    .filter(({ item, surface }) => {
      if (item.dataGate in HUB_GROUP_BY_GATE) return gateOpen[item.dataGate];
      if (surface.yieldsTo in HUB_GROUP_BY_GATE) return !gateOpen[surface.yieldsTo];
      return true;
    })
    .map((entry) => ({
      id: entry.item.id,
      // MEH-2975: the hub tab lands on the first hub route whose supply gate
      // is open, not on an empty «אירועים» when the supply is elsewhere.
      href:
        entry.item.dataGate in HUB_GROUP_BY_GATE
          ? hubLandingHref(supply, HUB_GROUP_BY_GATE[entry.item.dataGate])
          : entry.item.href,
      Icon: BOTTOM_NAV_ICONS[entry.item.id],
      label: t(entry.surface.labelKey),
    }));
  // The fourth tab. Unlike `destinations` above it is NOT dropped when absent:
  // this tab is the sheet's only trigger, so a missing record is a registry
  // error rather than a runtime state, and it is asserted here so the failure
  // is loud and UNIFORM.
  //
  // Without this, the only read of the record sits in the guest arm of the
  // aria-label ternary below — so deleting it would crash guests and leave
  // signed-in users working, which is the worst of both worlds: an
  // audience-dependent failure that a logged-in developer would not see.
  // `itemsForSurface` throws on an unknown surface for the same reason.
  const accountTab = byId.get("account");
  if (!accountTab) {
    throw new Error('nav-registry: the bottomNav surface is missing its "account" record');
  }

  // MEH-852: single directional liquid-stretch indicator. A nav-level capsule
  // (not a per-tab layoutId) measures the ACTIVE route tab's rect and animates
  // left+width — the leading edge springs snappier than width, so it elongates
  // along the travel path then contracts (ADR-023). RTL-safe: offsetLeft/Width
  // are real measured rects, direction-agnostic. Re-measures on resize.
  const navRef = useRef(null);
  const tabRefs = useRef([]);
  const [indicator, setIndicator] = useState(null);
  const activeRouteIndex = destinations.findIndex((d) => isActive(d.href));
  useEffect(() => {
    const measure = () => {
      const el = tabRefs.current[activeRouteIndex];
      const nav = navRef.current;
      if (!el || !nav) return setIndicator(null);
      setIndicator({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [activeRouteIndex]);

  // MEH-1950: publish the pill's EXPANDED clearance (viewport bottom → pill
  // top = safe-area + 16px gutter + expanded pill height) to the
  // `--bottom-nav-clearance` CSS var on <html> — the MEH-850 `--cookie-banner-h`
  // precedent, inverted. CookieBanner derives its bottom offset from this var
  // instead of carrying a hardcoded twin of the pill geometry, so a change to
  // the PILL'S OWN height can never silently eat the banner's 8px gap.
  //
  // MEH-2148: this note used to end "(the four other bottom reserves — globals.css
  // --bottom-inset 5rem, MapClient 96px, ChatWidget/BackToTop 88px — still carry
  // static copies; MEH-1703's registry is their home. This var covers the
  // banner↔pill pair only.)" That is no longer true, and it undercounted: there
  // were EIGHT, not four. All eight now derive from this var —
  // CookieBanner (the original), globals.css --bottom-inset, MapClient's map
  // padding, MapBottomSheet's list padding, FavoritesClient's alert sheet,
  // Toaster, InstallPrompt, ChatWidget and BackToTop. Every one keeps a static
  // fallback: this var is ABSENT on desktop (the pill is md:hidden so height is
  // 0), on producer pages (the MEH-2148 gate unmounts the pill), and before
  // hydration on a page that shows the pill (on a page without it, MEH-3818's
  // no-pill <style> sets it in the server HTML) — so a consumer with no fallback would collapse to 0 in three
  // routine states, not exotic ones.
  //
  // Two of the eight were not parity swaps: MapBottomSheet and FavoritesClient
  // each carried 64px against a live clearance of 72–106px, so their content sat
  // under the pill. Those moved by +16px at the fallback, deliberately.
  //
  // Two deliberate non-features (review F1): publishes are SKIPPED while the
  // MEH-1014 compact state is active, and DEBOUNCED 150ms past the last
  // ResizeObserver/resize event — otherwise the 56→48 scroll minimize (and the
  // height transition back) would slide the fixed banner with every scroll
  // direction change. The var freezes at the expanded value; compact only
  // WIDENS the real gap, so no-overlap holds while the banner stays still.
  //
  // Height 0 (md:hidden desktop) or no pill rendered (producer-detail gate) →
  // var removed; consumers fall back to the static expanded-geometry value.
  // Deps [pathname]: the pill mounts/unmounts on navigation (the
  // isProducerDetail gate below), so re-grab the ref each route change.
  // Same expression as `isCompact` below, mirrored into a ref on purpose: the
  // publish effect must READ the compact state without DEPENDING on it. Putting
  // `compact`/`sheetOpen` in that effect's dep array would tear down and
  // reinstall the ResizeObserver and the resize listener on every scroll
  // minimize/expand — the subscription churn this ref avoids.
  // (An earlier version of this comment claimed a TDZ hazard. That was wrong:
  // effects run after the render body, so `isCompact` would be initialized by
  // then. Reviewer caught it; the reason is subscription churn, not TDZ.)
  const compactRef = useRef(false);
  useEffect(() => {
    compactRef.current = compact && !sheetOpen;
  }, [compact, sheetOpen]);
  // MEH-2490: routes with their own top nav and NO bottom layer at all (the
  // gates at the end of this component). Removing the var there let every
  // consumer fall back to the expanded-pill value, so the owner dashboard and
  // /admin kept ~80px of dead padding under the last row at 375 for a pill
  // that never renders. On these routes the clearance is the safe area plus a
  // 12px gutter: Toaster reads this var with no gap of its own, so a bare
  // safe-area value set toasts flush on the screen edge (review on #3783).
  // The producer-detail gate is NOT in this set: its StickyContactBar is a
  // bottom layer, and the fallback is what keeps content clear of it.
  const noBottomChrome =
    isAdminRoute(pathname) || isOwnerDashboardRoute(pathname) || isRegisterRoute(pathname);
  // iOS drift pin: the clearance is the SHELL's own height (pill + safe-area + 16px
  // gutter), not `innerHeight - pill.top`. The two are equal while the pill sits
  // where CSS puts it — but iOS 26 Safari can leave every fixed-bottom layer
  // parked hundreds of px above the viewport bottom after the keyboard closes
  // (WebKit 297779; IosViewportPin.jsx). The old position-based reading turned
  // that drift into a ~300px clearance, which <body> then reserved as padding:
  // the empty cream band under the footer in Sapir's 31/10 screenshot. A height
  // is position-independent, so a misplaced pill can no longer inflate it.
  const shellRef = useRef(null);
  useEffect(() => {
    const root = document.documentElement;
    const shell = shellRef.current;
    if (!shell) {
      if (noBottomChrome) {
        root.style.setProperty("--bottom-nav-clearance", NO_PILL_CLEARANCE);
        return () => root.style.removeProperty("--bottom-nav-clearance");
      }
      root.style.removeProperty("--bottom-nav-clearance");
      return;
    }
    const publish = () => {
      // Frozen while compact — the last expanded value keeps applying.
      if (compactRef.current) return;
      const { height } = shell.getBoundingClientRect();
      if (height === 0) {
        root.style.removeProperty("--bottom-nav-clearance");
        return;
      }
      root.style.setProperty("--bottom-nav-clearance", `${Math.round(height)}px`);
    };
    let debounceId;
    const schedule = () => {
      clearTimeout(debounceId);
      debounceId = setTimeout(publish, 150);
    };
    publish();
    window.addEventListener("resize", schedule);
    let ro;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(schedule);
      ro.observe(shell);
    }
    return () => {
      clearTimeout(debounceId);
      window.removeEventListener("resize", schedule);
      if (ro) ro.disconnect();
      root.style.removeProperty("--bottom-nav-clearance");
    };
  }, [pathname, noBottomChrome]);

  // MEH-1014: the sheet always renders the pill expanded (it must sit above its
  // own sheet at full size), so the render-time compact flag folds in sheetOpen.
  const isCompact = compact && !sheetOpen;

  // Active = green ink (text-primary) over the shared tint indicator; idle =
  // muted. `relative` keeps icon/label (z-10) above the z-0 capsule. MEH-1014:
  // the tap target relaxes from 44→40px min-height in compact mode.
  const tabCls = (active) =>
    [
      // MEH-3125: min-w-0, not 64px. Five tabs (with «הזדמנויות») at 64px
      // pushed «חשבון» off a 320px screen (E2E 43/44); flex-1 shares the
      // width and the longest label (46px) still fits a 52px tab at 320.
      "relative w-full min-w-0 flex flex-col items-center justify-center gap-[4px]",
      isCompact ? "min-h-[40px]" : "min-h-touch",
      // NAV — label-clip fix: py-1.5 → py-1. The 22px icon + 4px gap + label
      // wrapper overflowed the expanded pill's inner box; trimming the tab's
      // own vertical padding (min-h-touch still guarantees the ≥44px tap
      // target) recovers the room so all four labels sit fully inside.
      "rounded-full px-1 py-1 transition-colors duration-fast ease-quart motion-reduce:transition-none focus-ring",
      // MEH-919: inactive label darkened from fg-muted (#5c584f → 3.53 on the
      // sage nav capsule) to #4b4841 (4.55) for WCAG AA; active stays text-primary.
      active ? "text-primary" : "text-[#4b4841]",
    ].join(" ");
  // z-10 lifts icon + label above the z-0 tint capsule.
  const labelCls = "relative z-10 font-body text-2xs font-semibold leading-none";
  // MEH-1014: label collapse wrapper. overflow-hidden clips the text as
  // max-height animates to 0; opacity fades it in tandem. Only height/opacity/
  // max-height transition (the pill has no backdrop-filter since MEH-4161). motion-reduce → instant.
  // NAV — label-clip fix: `leading-none` collapses the wrapper's OWN line-box
  // strut (it otherwise inherited the 24px base line-height, seating the 10.5px
  // glyphs at the bottom of a tall strut where `overflow-hidden` clipped their
  // descenders); `shrink-0` stops the flex column from compressing the wrapper
  // when the tab is tight (the compression re-introduced the clip); `max-h-4`
  // → `max-h-5` gives the expanded label a hair of headroom. The collapsed
  // state (`max-h-0`) is unchanged so MEH-1014 minimize still fully hides labels.
  const labelWrapCls = [
    "relative z-10 block shrink-0 overflow-hidden text-center leading-none",
    "transition-[opacity,max-height] duration-base ease-quart motion-reduce:transition-none",
    isCompact ? "opacity-0 max-h-0" : "opacity-100 max-h-5",
  ].join(" ");

  // Static tint capsule for the account tab (not on the route track — the route
  // tabs share the single MEH-852 liquid-stretch indicator instead).
  const capsuleCls = "absolute inset-0 rounded-full bg-primary/10 z-0 pointer-events-none";

  // MEH-1202: on /producer/[id] the StickyContactBar ("שליחת הודעה", z-[598],
  // bottom-16) is the single bottom chrome layer — BottomNav stacked a SECOND
  // fixed bottom bar under it. Gate BottomNav OFF this route so mobile shows one
  // bottom layer, not two. Placed after every hook so rules-of-hooks holds.
  if (isProducerDetail(pathname)) return null;
  // MEH-3818: on the no-pill routes below, the server HTML already carries the
  // no-pill clearance, so whatever reads --bottom-nav-clearance (the cookie
  // banner, toasts) is placed right from the first paint. Before, the var
  // was set by the effect above only after hydration, and the cookie banner
  // dropped 60px on every admin / dashboard / sign-up page (0.016 shift). The
  // effect still sets the same value inline; this rule leaves with the route.
  const noPillStyle = (
    <style
      data-no-bottom-chrome=""
      dangerouslySetInnerHTML={{ __html: `:root{--bottom-nav-clearance:${NO_PILL_CLEARANCE}}` }}
    />
  );
  // MEH-2359: /admin has its own mobile nav (admin/AdminLayoutClient.jsx horizontal strip);
  // the consumer BottomNav floated over the approvals table at 375 (measured
  // 26/10, qa-artifacts/MEH-2359). Gate it off the admin subtree as a whole.
  if (isAdminRoute(pathname)) return noPillStyle;
  // MEH-2431: same for the owner dashboard, which has its own tab nav
  // (producer/dashboard/DashboardLayoutClient.jsx). The pill covered rows of the locations
  // list at 375 (27/10 audit). This reverses MEH-1202's "dashboard subtree
  // keeps the nav"; the header logo leads back to the site, where the nav returns.
  if (isOwnerDashboardRoute(pathname)) return noPillStyle;
  // MEH-2927 (pilot B3c): the registration flow. Measured at the iPhone VISUAL
  // viewport rather than the device height — at 375x667 one pixel of the 48px
  // «מתחילים» button was visible and unobstructed, at 390x664 sixteen. The
  // pill contributes 6px of that at one size and none at the others; the
  // cookie banner and the fold do the rest, which is why the answer is to take
  // the pill off the flow rather than lift one button over it (Sapir, 11/11).
  if (isRegisterRoute(pathname)) return noPillStyle;

  return (
    <>
      {/* Floating shell — full-width row with ~14px side gutters (px) + a
          safe-area-inset + 16px bottom gutter; holds the wide pill. */}
      {/* MEH-1253: this full-width fixed wrapper was a click-SHIELD — the
          transparent band (side gutters + the safe-area/16px paddingBottom
          below the pill) swallowed clicks/scroll on page content under it.
          pointer-events-none here + pointer-events-auto on the <nav> pill lets
          the band pass events through while the pill stays fully interactive.
          Same fix as the Header shield (MEH-1251 Chunk B, PR #1805 `8f0d0ffa`).
          Only ONE wrapper here (no intermediate shell like Header), so one
          none + one auto suffices. pointer-events only — no visual/layout/z
          change. onFocusCapture still fires: pointer-events-none does not block
          focus events (keyboard/programmatic), only pointer hit-testing. */}
      {/* iOS drift pin: vv-pin (globals.css) re-seats the shell on the screen
          bottom when iOS 26 leaves fixed layers drifted (IosViewportPin.jsx). */}
      <div
        ref={shellRef}
        className="vv-pin md:hidden fixed bottom-0 inset-x-0 z-bottom-nav flex justify-center px-[14px] pointer-events-none"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 16px)" }}
        // MEH-1014: any focus landing inside the pill forces it back to full
        // size (mirror of the MEH-734 focus guard). onFocusCapture catches it
        // on the way down before the focused control is a collapsed label.
        onFocusCapture={expandOnFocus}
      >
        {/* MEH-4161: .nav-pill-glass is a SOLID surface now (no blur — WebKit
            bug 298709 glitches a blur inside fixed/sticky chrome on iPhone).
            History: MEH-789 (chunk 3) made it frosted warm glass; shadow kept.
            MEH-1014 minimize transitions height only. MEH-852 size tune: wide pill (w-full, ~14px side margins
            from the shell px); rounded-full = radius height/2. Tabs flex-1.
            MEH-1014: h-14→h-12 (56→48px) + p-1.5→p-1 when compact; only height
            transitions (padding + labels handled separately). */}
        <nav
          ref={navRef}
          aria-label={t("nav.mobile_label")}
          data-testid="bottom-nav"
          className={[
            // MEH-1253: pointer-events-auto re-enables events on the pill (and
            // everything inside it — tabs, account button)
            // after the wrapper shield set pointer-events-none above.
            "relative w-full flex items-stretch justify-between gap-1 rounded-full nav-pill-glass shadow-lg pointer-events-auto",
            "transition-[height] duration-base ease-quart motion-reduce:transition-none",
            isCompact ? "h-12 p-1" : "h-14 p-1.5",
          ].join(" ")}
        >
          {/* MEH-852: single directional liquid-stretch indicator for the active
              route tab (replaces the per-tab layoutId capsule). Leading edge
              (left) springs snappier than width → elongates along travel, then
              settles. prefers-reduced-motion → instant (MotionConfig, layout.js).
              rtl-ok: left/width are measured real rects (offsetLeft/offsetWidth),
              direction-agnostic — not physical Tailwind classes. */}
          {indicator && (
            <LazyMotion features={loadMotionFeatures} strict>
              <m.div
                aria-hidden="true"
                className="absolute top-1.5 bottom-1.5 rounded-full bg-primary/10 z-0 pointer-events-none"
                initial={false}
                animate={{ left: indicator.left, width: indicator.width }}
                transition={{
                  left: { type: "spring", stiffness: 700, damping: 34, mass: 1 },
                  width: { type: "spring", stiffness: 320, damping: 30, mass: 1 },
                }}
              />
            </LazyMotion>
          )}
          {destinations.map((tab, idx) => {
            const active = isActive(tab.href);
            const Icon = tab.Icon;
            return (
              <div
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                className="relative flex-1 flex"
              >
                <Link prefetch={false}
                  href={tab.href}
                  // MEH-3628: load the page from the first touch (Sapir 21/11);
                  // not the tab already open.
                  {...(active ? {} : intent(tab.href))}
                  className={tabCls(active)}
                  aria-current={active ? "page" : undefined}
                >
                  {/* MEH-852: the active tint is the shared nav-level indicator
                      above — no per-tab capsule here anymore. */}
                  <Icon
                    size={24}
                    weight={active ? "fill" : "regular"}
                    aria-hidden="true"
                    className="relative z-10"
                  />
                  <span className={labelWrapCls}>
                    <span className={labelCls}>{tab.label}</span>
                  </span>
                </Link>
              </div>
            );
          })}

          {/* Account — toggles the sheet (not a route). Avatar when logged in. */}
          <div className="relative flex-1 flex">
            <button
              type="button"
              onClick={() => setSheetOpen((v) => !v)}
              aria-haspopup="dialog"
              aria-expanded={sheetOpen}
              aria-label={
                user
                  ? t("account.menu.aria", { name: user.name })
                  : t(accountTab.surface.labelKey)
              }
              className={tabCls(sheetOpen)}
            >
              {/* MEH-843: same quiet tint as the route tabs, but static — the
                  account tab is a sheet toggle, not a route, so no layoutId. */}
              {sheetOpen && <span className={capsuleCls} aria-hidden="true" />}
              {user ? (
                // Avatar: green token circle + white initial (MEH-20 treatment,
                // old raw-hex green → bg-primary token); image when one is set.
                // MEH-3069: the shared circle (ui/Avatar).
                // MEH-3539: decorative — the button's aria-label names the person.
                <Avatar src={user.avatar_url} name={user.name} size={24} className="z-10" decorative />
              ) : (
                <User
                  size={24}
                  weight={sheetOpen ? "fill" : "regular"}
                  aria-hidden="true"
                  className="relative z-10"
                />
              )}
              <span className={labelWrapCls}>
                {/* MEH-991 (NAV-14): P6 spec — logged-in label is the user's name
                    (first word, ellipsized to the tab width); guests keep "חשבון".
                    block+truncate so it clips inside the flex-1 tab (an inline
                    span ignores max-width/overflow). */}
                <span className={`${labelCls} block truncate`}>
                  {user?.name ? user.name.split(" ")[0] : t("nav.account")}
                </span>
              </span>
            </button>
          </div>
        </nav>
      </div>

      {/* MEH-1703 chunk 3: no `showBiz` — the sheet reads the MEH-669 gate off
          the registry itself (audience "consumer"), so the predicate has one
          owner instead of being computed here and threaded across a prop. */}
      <AccountSheet
        open={sheetOpen}
        onClose={closeSheet}
        user={user}
        logout={logout}
      />
    </>
  );
}
