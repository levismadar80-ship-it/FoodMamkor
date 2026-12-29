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
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { House, MapTrifold, Tag, User } from "@phosphor-icons/react";
import { useAuth } from "@/lib/auth-context";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-3628
import { useTranslations } from "next-intl";
import AccountSheet from "@/components/AccountSheet";
import { itemsForSurface } from "@/lib/nav-registry";
import { useEventsNavGate } from "@/lib/use-events-nav-gate";
import { useExperiencesNavGate } from "@/lib/use-experiences-nav-gate";
import { isHubPath, opportunitiesHref } from "@/lib/hub-landing";
import { useHubNavGate } from "@/lib/use-hub-nav-gate";
import { useOpportunitiesTab } from "@/lib/use-opportunities-tab";
import { prefersReducedMotion } from "@/lib/reduced-motion";
import { useListMap } from "@/lib/card-view";
import { isAdminRoute, isOwnerDashboardRoute, isDraftPreview } from "@/lib/bottom-nav-routes";
import Avatar from "@/components/ui/Avatar";
import BottomNavCart from "@/components/BottomNavCart"; // MEH-4821
import Pressable from "@/components/ui/Pressable";

// MEH-2490: what the routes with a nav of their own (lib/bottom-nav-routes.js) publish instead of removing the var.
const NO_PILL_CLEARANCE = "calc(env(safe-area-inset-bottom, 0px) + 12px)";
// The floating bar's own height: the pill (h-15), the gap under it and the safe
// area, sent with the server HTML on phones. The consumers' 4.5rem fallback adds
// the gap and the safe area instead of taking the larger; without this rule the map, the cookie banner and every other
// reserve moved by that gutter when the effect below published the real height
// after hydration (map-banner-controls «does not move when the page hydrates»).
// md:hidden bar → the rule stops at md, where the var stays absent as before.
const BAR_CLEARANCE = "calc(3.75rem + max(0.75rem, env(safe-area-inset-bottom, 0px)))";
// MEH-2927 (pilot B3c): the registration flow. Same shape as the two above —
// a surface whose own primary action sits where this pill floats. Imported
// rather than redeclared: InstallPrompt gates on the same fact, and two
// copies of one predicate is the Smell #1 shape (workflow.md). Same reason
// `isProducerDetail` is imported above.

/**
 * Floating mobile tab bar: the tabs in one pill, the cart in a circle of its own
 * beside it (Sapir 28/12/2026; solid, without glass or blur). Its
 * measures and movement follow a recording of the bar Sapir likes: 60px high, a
 * 50px grey fill under the open tab that glides in from the side of the last one,
 * and a bar that swells a little under the finger. Site destinations and icons are independent of the
 * presentation. One local tint capsule marks the selected tab, with no scroll-
 * driven changes. Every tab shows its word under the icon, at every scroll
 * position: Sapir read a tab bar without words as a fault (MEH-4059, 06/12), and
 * asked for them again after Nielsen Norman's advice to name every navigation
 * icon (28/12). The cart beside them has only its icon, named for a screen reader. The account button
 * is still a dialog toggle, not a route.
 */
const TAB_LABEL_CLS = "relative z-10 max-w-full truncate text-2xs leading-none font-medium";
// MEH-1703 chunk 3: the pill's destination sequence. Order lives HERE and not
// in the registry because it genuinely differs per shell — the Header renders
// none of them, this pill renders home/map/opportunities, and no single
// declaration order describes both (the chunk-0 finding; see the SHAPE NOTE in
// lib/nav-registry.js). The registry supplies identity — which items exist,
// their hrefs and their i18n keys — and this array supplies sequence.
//
// MEH-4467 (Sapir 28/12): the bar is the same on every page and every day:
// גלו · מפה · חשבון, and the cart after them (BottomNavCart). It never swaps a
// tab for another, as Apple's guidelines ask. «הזדמנויות» (events, experiences,
// group buys, surprise bags) joins once, after the map, and stays
// (lib/use-opportunities-tab.js); with it the bar holds five, the Material cap.
const BOTTOM_NAV_ORDER = ["home", "map", "opportunities"];
// Icons stay shell-local for the same reason: the pill's Phosphor set is
// a rendering decision, not an identity one, and the Header uses none of them.
const BOTTOM_NAV_ICONS = {
  // A house, with the word «גלו»: the drawing says it is the home page, the
  // word says what is there.
  home: House,
  map: MapTrifold,
  opportunities: Tag,
};
// Both glyphs use the same 26px box, the outline with a line of 2px. Blend outline and fill instead of
// replacing the SVG or animating the icon's position, size, or rotation.
function NavGlyph({ Icon, selected, route = false }) {
  const layer = "pointer-events-none absolute inset-0 motion-safe:transition-opacity motion-safe:duration-[120ms] motion-safe:ease-out";
  return (
    <span className="relative z-10 block size-[26px] shrink-0 transition-opacity duration-[120ms] group-active:opacity-60" aria-hidden="true"
      data-bottom-nav-route-icon={route ? "" : undefined}>
      {/* icon-ok: 26, as large as the icons of the bar Sapir picked from a recording */}
      <Icon size={26} weight="regular" stroke="currentColor" strokeWidth={4} data-nav-outline=""
        className={`${layer} ${selected ? "opacity-0" : "opacity-100"}`} />
      {/* icon-ok: 26, the same box as the outline */}
      <Icon size={26} weight="fill" data-nav-fill=""
        className={`${layer} ${selected ? "opacity-100" : "opacity-0"}`} />
    </span>
  );
}

export default function BottomNav() {
  const nameId = useId();
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const intent = useIntentPrefetch(); // MEH-3628
  const t = useTranslations();
  const [sheetOpen, setSheetOpen] = useState(false);
  // Stable identity so AccountSheet's focus effect (deps [open, onClose]) runs
  // only on open-state transitions — an inline arrow would re-fire it on every
  // re-render while the sheet is open and bounce keyboard focus.
  const closeSheet = useCallback(() => setSheetOpen(false), []);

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

  // Where «הזדמנויות» leads: the first of its pages with something to show. Each
  // hook shares its one request with the Footer and starts from the answer the
  // server rendered (MEH-4060). None of them decides whether the tab is there.
  const tabJoined = useOpportunitiesTab();
  const supply = {
    events: useEventsNavGate(),
    experiences: useExperiencesNavGate(),
    groupBuys: useHubNavGate("groupBuys"),
    rescue: useHubNavGate("rescue"),
  };

  const listMap = useListMap();
  /** @param {{ id: string, href: string }} tab */
  const isActive = ({ id, href }) => {
    const path = pathname || "/";
    if (id === "opportunities") return isHubPath(path);
    const [page] = href.split("?");
    return page === "/" ? path === "/" : path.startsWith(page);
  };

  // The destination links + the account tab (rendered separately — it toggles
  // the sheet instead of navigating). Identity from the registry, sequence
  // from BOTTOM_NAV_ORDER, icons from BOTTOM_NAV_ICONS.
  //
  // `nav.discover` labels home here. The desktop header's own home link and
  // its `nav.explore` key left with MEH-3080 (11/12); the logo goes home there.
  const destinations = BOTTOM_NAV_ORDER.map((id) => byId.get(id))
    .filter(Boolean)
    .filter(({ item }) => item.dataGate !== "opportunities-tab" || tabJoined)
    .map((entry) => ({
      id: entry.item.id,
      href:
        entry.item.id === "opportunities"
          ? opportunitiesHref(supply)
          : // Over a list, its own businesses on the map, as the button above it.
            (entry.item.id === "map" && listMap) || entry.item.href,
      Icon: BOTTOM_NAV_ICONS[entry.item.id],
      label: t(entry.surface.labelKey),
    }));
  // The last tab. Unlike `destinations` above it is NOT dropped when absent:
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
  // Publishes are DEBOUNCED 150ms past the last ResizeObserver/resize event,
  // so a resize in progress does not slide the fixed banner with every frame.
  //
  // Height 0 (md:hidden desktop) or no pill rendered (producer-detail gate) →
  // var removed; consumers fall back to the static expanded-geometry value.
  // Deps [pathname]: the pill mounts/unmounts on navigation (the
  // isProducerDetail gate below), so re-grab the ref each route change.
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
  // On the way to a page without the pill the var goes together with the pill,
  // not after it: a change on <html> restyles every element, and doing it later
  // made the tap that opened a business page wait for that twice. While the
  // pill stays, or between two pages that never had it, the effect above replaces
  // the value and nothing is removed early.
  useLayoutEffect(
    () => () => {
      if (!shellRef.current && !noBottomChrome) document.documentElement.style.removeProperty("--bottom-nav-clearance");
    },
    [pathname, noBottomChrome],
  );

  const tabCls = (active) =>
    [
      "group relative w-full min-w-0 flex flex-col items-center justify-center gap-0.5 min-h-touch rounded-full focus-ring",
      "transition-colors duration-fast ease-quart motion-reduce:transition-none",
      active ? "text-text" : "text-fg-muted",
    ].join(" ");
  const selectedIndex = sheetOpen ? destinations.length : destinations.findIndex(isActive);
  const slotCount = destinations.length + 1;
  // The fill glides in from the side of the last tab and appears on the way,
  // while the bar settles from its swell; before paint, so it never flashes at the
  // new place first. A tab that joins the bar moves the fill without a glide. `translate` adds to the `transform` that holds the
  // fill's place, and none of this is a layout shift.
  const fillRef = useRef(/** @type {HTMLSpanElement | null} */ (null));
  const last = useRef({ index: selectedIndex, slots: slotCount });
  useLayoutEffect(() => {
    const { index: from, slots } = last.current;
    last.current = { index: selectedIndex, slots: slotCount };
    if (slots !== slotCount) return;
    const fill = fillRef.current;
    if (!fill?.animate || from < 0 || from === selectedIndex) return;
    if (prefersReducedMotion()) return;
    const side = Math.sign(from - selectedIndex) * (getComputedStyle(fill).direction === "rtl" ? -1 : 1);
    fill.animate([{ translate: `${side * 100}%` }, { translate: "0px" }], {
      duration: 420,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    });
    fill.animate([{ opacity: 0 }, { opacity: 0, offset: 0.2 }, { opacity: 1 }], { duration: 420 });
    fill.closest("[data-bottom-nav-pill]")?.animate([{ transform: "scale(1.032, 1.04)" }, { transform: "none" }], {
      duration: 200,
      easing: "ease-out",
    });
  }, [selectedIndex, slotCount]);
  const slotWidth = `calc(100% / ${slotCount})`;

  // MEH-1202: on /producer/[id] the StickyContactBar ("שליחת הודעה", z-[598],
  // bottom-16) is the single bottom chrome layer — BottomNav stacked a SECOND
  // fixed bottom bar under it. Gate BottomNav OFF this route so mobile shows one
  // bottom layer, not two. Placed after every hook so rules-of-hooks holds.
  // The private preview of that page has the same bar at its bottom.
  if (isProducerDetail(pathname) || isDraftPreview(pathname)) return null;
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
      <style
        data-flat-bottom-nav=""
        dangerouslySetInnerHTML={{ __html: `@media (max-width: 767.98px){:root{--bottom-nav-clearance:${BAR_CLEARANCE}}}` }}
      />
      {/* The shell is as high as the room the bar takes, so the measured reserve
          protects the cookie banner, toasts and the map. Its fade keeps what
          scrolls behind the gap under the pill quiet. */}
      <div
        ref={shellRef}
        className="vv-pin md:hidden fixed bottom-0 inset-x-0 z-bottom-nav pointer-events-none bg-gradient-to-t from-background via-background/80 to-transparent px-3.5 min-[360px]:px-6"
        data-parse-whole=""
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))" }}
      >
        <nav aria-label={t("nav.mobile_label")} data-testid="bottom-nav"
          className="relative mx-auto flex h-[3.75rem] w-full max-w-screen-sm items-stretch gap-2">
          {/* The tabs are one group; the cart stands apart after them. */}
          <div data-bottom-nav-pill="" className="group/pill pointer-events-auto relative min-w-0 flex-1 rounded-full bg-surface p-[5px] motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-quart motion-safe:has-[:active]:scale-x-[1.032] motion-safe:has-[:active]:scale-y-[1.04]">
          {/* Under both shapes, so neither one shades the other. */}
          <span className="absolute inset-0 -z-10 rounded-full shadow-lg" aria-hidden="true" />
          <div className="relative flex h-full items-stretch justify-between">
          {/* One moving background, not one fading background per icon. The
              absolute track shares the links' padding. Logical start follows
              RTL automatically. */}
          {selectedIndex >= 0 && (
            <span key={slotCount} className="pointer-events-none absolute inset-0" aria-hidden="true">
              <span
                ref={fillRef}
                data-bottom-nav-indicator=""
                data-selected-index={selectedIndex}
                // By transform, not inset: each inset frame was a layout shift (spec 74).
                className="absolute inset-y-0 start-0 [--bottom-nav-dir:1] rtl:[--bottom-nav-dir:-1]"
                style={{
                  inlineSize: slotWidth,
                  transform: `translateX(calc(var(--bottom-nav-dir) * ${selectedIndex} * 100%))`,
                }}
              >
                {/* Under a finger the fill leaves at once and waits a moment before
                    it comes back, so a page that opens at once shows it only
                    at the new tab. */}
                <span className="absolute inset-0 nav-open-fill rounded-full transition-opacity delay-150 duration-200 group-has-[:active]/pill:opacity-0 group-has-[:active]/pill:delay-0 group-has-[:active]/pill:duration-[70ms]" />
              </span>
            </span>
          )}
          {destinations.map((tab) => {
            const active = isActive(tab);
            const Icon = tab.Icon;
            const selected = active && !sheetOpen;
            return (
              <div
                key={tab.id}
                className="relative flex-1 flex"
              >
                <Link prefetch={false}
                  href={tab.href}
                  // MEH-3628: load the page from the first touch (Sapir 21/11);
                  // not the tab already open.
                  {...(active ? {} : intent(tab.href))}
                  className={tabCls(selected)}
                  aria-label={tab.label}
                  aria-current={active ? "page" : undefined}
                >
                  <NavGlyph Icon={Icon} selected={selected} route />
                  <span className={TAB_LABEL_CLS}><span>{tab.label}</span></span>
                </Link>
              </div>
            );
          })}

          {/* Account — toggles the sheet (not a route). Avatar when logged in. */}
          <div className="relative flex-1 flex">
            {/* Masked text, not an aria-label: see Header.jsx UserMenu (MEH-4467). */}
            {user && <span id={nameId} hidden data-clarity-mask="true">{t("account.menu.aria", { name: user.name })}</span>}
            <Pressable
              type="button"
              data-replay-tap="" // a tap before React runs is kept (MEH-4467)
              // iOS does not focus a tapped button; the sheet, and the chat opened
              // from it, return focus here on close (MEH-4821).
              onClick={(event) => {
                event.currentTarget.focus();
                setSheetOpen((v) => !v);
              }}
              aria-haspopup="dialog"
              aria-expanded={sheetOpen}
              aria-label={user ? undefined : t(accountTab.surface.labelKey)}
              aria-labelledby={user ? nameId : undefined}
              className={tabCls(sheetOpen)}
            >
              {user ? (
                // Avatar: green token circle + white initial (MEH-20 treatment,
                // old raw-hex green → bg-primary token); image when one is set.
                // MEH-3069: the shared circle (ui/Avatar).
                // MEH-3539: decorative — the hidden text beside the button names the person.
                <Avatar src={user.avatar_url} name={user.name} size={24} className="z-10" decorative />
              ) : (
                <NavGlyph Icon={User} selected={sheetOpen} />
              )}
              <span data-clarity-mask={user ? "true" : undefined} className={TAB_LABEL_CLS}>
                {user?.name ? user.name.split(" ")[0] : t("nav.account")}
              </span>
            </Pressable>
          </div>
          </div>
          </div>
          <BottomNavCart current={pathname === "/cart"} open={pathname === "/cart" && !sheetOpen} />
          <span data-parse-end="" hidden />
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
