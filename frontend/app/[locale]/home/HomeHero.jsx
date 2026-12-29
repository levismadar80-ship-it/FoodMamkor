// @ts-check
"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import DiscoverySearchBar from "@/components/DiscoverySearchBar";
import { requestDiscoveryLocation, useDiscoveryToolbarState } from "@/lib/mobile-discovery-toolbar";
import SeedMark from "@/components/brand/SeedMark";
import PageTitle from "@/components/ui/PageTitle";
import FadeInSection from "@/components/FadeInSection";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useCityLabel } from "@/lib/place-names-context";
import AssistantButton from "@/components/AssistantButton";
import HeaderMapLink, { YIELDS_TO_MAP } from "@/components/HeaderMapLink";
import { HERO_IMAGE, HERO_PHONE_IMAGE } from "@/lib/home-hero-image";
import { DISCOVERY_FILTER_ANCHOR_ID } from "@/lib/discovery-filter-anchor";

// The values data-greeting can take (lib/prehydration-flags-inline.js);
// HomeGreetingBeforePaint.test.jsx holds the two lists equal.
export const GREETING_KEYS = ["morning", "afternoon", "evening", "shana_tova", "chag", "chanuka", "purim", "tu_bishvat"];

// MEH-4519: the URLs live in lib/home-hero-image.js (the server page preloads them).
export { HERO_IMAGE, HERO_PHONE_IMAGE };

// MEH-643: ease-quart curve mirrored for Framer (JS) — same as the .ease-quart
// CSS utility (MEH-136, globals.css). Reduced-motion honored globally via
// <MotionConfig reducedMotion="user"> at the layout root (#1053).
/** @type {[number, number, number, number]} cubic-bezier control points */
const EASE_QUART = [0.25, 1, 0.5, 1];

// MEH-1690: headline scrim reinforcement — REQUIRED by this ticket's own
// restructure, not a style preference.
//
// `.scrim-ink` (globals.css) is a gradient over `inset-0`, so its stops are
// proportional to the BAND HEIGHT. Moving the pill and chips inside the band
// made it taller, which pushed the H1 from ~16% up the band to ~50% — into a
// far thinner part of the same gradient. Measured worst case (scrim composited
// over a blown-white photo highlight, the case globals.css:72 names) via
// qa-meh1690-contrast.mjs [deleted probe, docs/media-archive.md]:
//
//   H1 top line, before → 10.37:1 @375 · 8.41:1 @1440
//   H1 top line, after  →  3.36:1 @375 · 3.54:1 @1440   ← under the 4.5:1 floor
//
// 4.5:1 is mandatory here: IS 5568 makes WCAG AA a legal requirement, and this
// repo has the MEH-1771 precedent of dropping an `opacity-60` that measured
// 2.78:1 rather than shipping it. Raising the band's top padding was rejected —
// the arithmetic wants ~+118px on mobile, which re-breaks the ~700–800px laptop
// fold MEH-788 exists to protect.
//
// So the veil restores an absolute darkness floor across the text zone,
// independent of how tall the band grows, and tapers to 0 at the top so the
// produce photo still reads there. Tuned against the probe, not by eye.
// DO NOT edit `.scrim-ink` to fix this — it is shared, and the bottom band it
// draws is still correct; this is additive and local to the hero.
const HEADLINE_SCRIM =
  "linear-gradient(to top, rgb(28 26 23 / 0.40) 0%, rgb(28 26 23 / 0.40) 70%, rgb(28 26 23 / 0) 100%)";

// The flower's petals are the colours of the crates behind it, so on the photo
// it is the dark-surface version over a soft dark glow (MEH-4821).
const MARK_SCRIM =
  "radial-gradient(closest-side, rgb(28 26 23 / 0.8) 0%, rgb(28 26 23 / 0.62) 45%, rgb(28 26 23 / 0) 100%)";

// "/" on "/" is a no-op for Link, so the flower scrolls itself (MEH-900).
const scrollHomeToTop = () => window.scrollTo({ top: 0, behavior: "auto" });

/**
 * Render-blocking marker for the hero (flaky spec 64, 10/12/2026).
 *
 * The band's flow content is bottom-anchored (`justify-end` in a min-height
 * band, see the HomeHero docblock), so where the headline sits depends on the
 * pill and the chips AFTER it. Chrome paints a half-parsed document when the
 * parser yields (a slow phone, a loaded CI runner): with the pill or the chips
 * not parsed yet the headline was drawn 50–160px lower and jumped up a frame
 * later. Measured: layout shift 0.020–0.041 at scrollY 0 in 6 of 40 runs of
 * e2e/flows/64-home-filtered-link-no-swap.spec.ts under 4 workers, sources the
 * text block and the pill.
 *
 * `<link rel="expect" href="#id" blocking="render">` is the web platform's
 * document render-blocking (HTML spec; Chrome 124+): no frame is painted until
 * the element with that id is parsed. The target is the last child of the
 * band, so the first frame already holds the whole hero. A browser without it
 * ignores the link and paints as before. React 19 hoists the <link> into the
 * <head>, where the spec reads it. HomeHeroRenderBlock.test.jsx holds the
 * link and its target together.
 */
export const HERO_END_ID = "home-hero-end";

// MEH-3080 (11/12): the greeting is a small tag after the value line now, not
// words in front of it: a small line in light green over the photo's scrim.
// No fill (a dark fill is a new dark surface on the light site) and no gold
// (MEH-1690 keeps the gold out of the hero).
// No display class here: globals.css decides which one shows (a display
// utility would tie with [data-greeting-word] and could show them all).

/**
 * MEH-4467: until the page knows whether it offers a city, the place button may
 * already read «חיפה?» (globals.css), so a tap waits and then does what it said.
 * @param {{ city: string | null, ready: boolean, onPick: (city: string) => void } | undefined} offer
 * @param {string | null | undefined} label the place already chosen, if any
 * @param {() => void} pickPlace opens the place dialog
 */
function usePlaceTap(offer, label, pickPlace) {
  const asked = useRef(false);
  useEffect(() => {
    if (!asked.current || !offer?.ready) return;
    asked.current = false;
    if (offer.city && !label) offer.onPick(offer.city);
    else pickPlace();
  });
  return () => {
    if (offer && !offer.ready) asked.current = true;
    else pickPlace();
  };
}

/**
 * Hero section — S14 "Photography + Texture" composition (MEH-788 Phase 3).
 *
 * Full-bleed Ken Burns produce photo, height-capped (mobile ~44svh ≤360px /
 * desktop ~44svh 380–440px) — NOT 100vh, and short enough that the headline +
 * search + chips all clear a ~700–800px laptop fold on load (MEH-788: 560px
 * was too tall once search went in-flow).
 *
 * MEH-1690 — the photo is a LAYER, not a box the content has to fit after.
 * The band used to be a fixed-height `overflow-hidden` <section> with the
 * search pill as a SIBLING pulled back up over the seam by a negative margin
 * (`-mt-8`). That arithmetic is what put the pill across the photo's bottom
 * edge: measured pre-fix, the pill overhung the image by 26px at 375 and 18px
 * at 1440, and the chips row by 88px / 80px — half the search zone on the
 * photo, half on cream, so neither surface held it (Baymard: a search field's
 * prominence is set by its surroundings; one split across two has neither's).
 *
 * Now the photo + scrim are an absolutely-positioned layer pinned to
 * `inset-0`, and the headline, the pill and the chips are ordinary flow
 * children that DEFINE the band's height. "The pill sits inside the image" is
 * therefore true by construction rather than by a tuned magic number — it
 * survives a copy change, a font swap, or a chip wrapping to a second line,
 * none of which the old negative margin could absorb.
 *
 * Two things that look incidental and are not:
 *   · the section is `relative` with NO `z-index` and NO `isolate`, so it does
 *     not open a stacking context. HeroSearch's dropdown (`z-[1000]`, scoped
 *     inside the pill's own `z-10`) therefore resolves exactly as it did when
 *     the pill was a sibling — this restructure is deliberately z-neutral.
 *   · only the INNER image layer carries `overflow-hidden` (it clips the ≤1.06
 *     Ken Burns drift). The section itself must not, or the dropdown would be
 *     clipped by the very band it now sits inside.
 *
 * Ken Burns = the kenburns-right layer (globals.css), opposite direction to the
 * kenburns-left dividers below; honors prefers-reduced-motion (animation:none).
 *
 * Does NOT: own search routing (HeaderSearchSheet), ask for a location (the
 * one location control sits above the businesses list since MEH-3080:
 * HomeLocationControl.jsx), or restyle the navbar (parallel track).
 *
 * MEH-3080 (11/12, first screen): on a 390×844 phone the hero used to fill
 * the screen down to the trust band, so no business showed before scrolling.
 * The band is short now (min-h ~20svh, less padding, a 14px value line), and
 * the two chips that asked for a location («קרוב אליי», «משלוחים אליי») left
 * it for the one control above the list: with the timed banner that made
 * three places asking the same question. Everything left stays centred
 * (Sapir 11/12). The value line comes first and the greeting after it, as a
 * small tag, so the first thing read under the title says what the site is.
 * The md+ row of business photos that 74606339e put under the welcome is gone
 * again (13/12): it was not in Sapir's approved home order (ADR-046 row 2 is
 * title, value line, one trust line), and it showed four businesses on desktop
 * that the phone did not (69-viewport-parity.spec.ts, staging run 49052013199).
 *
 * History: MEH-99 (HeroSearch), MEH-41 (near-me), MEH-643 (Assembly-v2),
 * MEH-788 (#1055 Cloudinary+KB · #1063 scrim token · S14 capped-hero + cream
 * search/CTAs), MEH-1288 (surprise-me button beside near-me),
 * MEH-1476 (surprise-me relocated to the producers-grid end),
 * MEH-1643 (delivery-to-me ghost CTA beside near-me — 4-item CTA row:
 * filled primary + near-me ghost + delivery ghost + "how it works" link;
 * label is dynamic: "משלוחים ל{city}" when localStorage user_city is set),
 * MEH-1684 (search-zone redesign), MEH-1690 (composition — see below).
 *
 * MEH-1684 — the zone speaks ONE affordance language:
 *   · search = a full white pill (rounded-full, one soft shadow) with a
 *     circular filled submit inside it. It is the zone's ONLY primary CTA, so
 *     the solid "גלו בתי עסק" button that used to open the row is GONE (search
 *     is how you discover; `onScrollDown` therefore left this component's API).
 *   · the row below is now CHIPS, not CTAs — one style behind a muted editorial
 *     prefix. Both chips keep their pre-existing wiring untouched: near-me is
 *     still MEH-41 geolocation, delivery is still MEH-1643's user_city path.
 * MEH-1369's "exactly ONE filled primary" invariant is preserved, now with the
 * circular submit holding that slot instead of a scroll button.
 *
 * MEH-1690 — MEH-1684 got the COMPONENTS right and the COMPOSITION wrong: it
 * replaced one overloaded row with a column of three short centred rows
 * stranded on empty cream. Three things left the hero zone entirely, and the
 * removals are the point of the ticket, not a side effect:
 *   · the trust line — an accent-gold seal glyph plus the hand-checked claim.
 *     It duplicated the claim the social-proof bar made immediately below,
 *     and under a search field the eye is looking for a hint about SEARCH, not
 *     a claim about the directory. Its gold seal was also the only
 *     accent-coloured mark above the fold. (ADR-046, 12/12, put the band's own
 *     sentence in the hero as plain text; MEH-3080, 15/12, took it out again:
 *     the hero is the title and one value sentence, ADR-046 row 2.)
 *   · the how-it-works text link. The block it pointed at (`#how-it-works`)
 *     was itself removed from home in MEH-2441, so there is no anchor left.
 * Neither the removed copy nor its message keys are quoted anywhere in this
 * file ON PURPOSE: the ticket's absence assertions are greps, and a comment
 * naming the string would answer 1 forever and hide a real regression.
 * The second gold seal above the fold — the Header's desktop trust strip
 * (`Header.jsx:225`) — is deliberately NOT touched here: that is MEH-1692, at a
 * different risk tier.
 */
/** @param {{ locale?: string, discoveryEntry?: {city?: string|null, near?: boolean, loading?: boolean, fulfillment?: string, onPick: () => void, savedCity?: { city: string | null, ready: boolean, onPick: (city: string) => void }} }} props */
export function HomeHero({ locale = "he", discoveryEntry = undefined } = {}) {
  const t = useTranslations();
  const cityLabel = useCityLabel();
  const toolbar = useDiscoveryToolbarState("/");
  const pickPlace = () => (discoveryEntry?.onPick ? discoveryEntry.onPick() : requestDiscoveryLocation("/"));
  const offer = discoveryEntry?.savedCity;
  // From home's own state, not the toolbar's copy, which is registered later.
  const locationLabel = discoveryEntry
    ? cityLabel(discoveryEntry.city) || (discoveryEntry.near ? t("home.location.near_me") : null)
    : toolbar?.locationLabel;
  const onLocation = usePlaceTap(offer, locationLabel, pickPlace);
  // One bar at both widths: what it shows and does is written once.
  const bar = {
    showLocation: Boolean(discoveryEntry),
    locationLabel,
    locationAriaName: t("home.location.fulfillment_and_area"),
    onLocation,
    onSearch: (/** @type {HTMLElement} */ target) => window.dispatchEvent(new CustomEvent("home:open-search", { detail: target })),
    savedCity: offer,
    toolbar, reserveFilter: true, className: "shadow-sm",
  };
  const heroRef = useRef(/** @type {HTMLElement | null} */ (null));

  // Where the search bar docks: the scroll offset at which its slot (28px
  // above the photo's lower edge) reaches the top. Only the band behind the
  // docked bar reads it, so a first paint without it moves nothing.
  const dockObserver = useRef(/** @type {ResizeObserver | null} */ (null));
  // Written after the paint, so coming back to home does not wait for it: a
  // change on <html> restyles every element.
  useEffect(() => {
    const hero = heroRef.current;
    if (!hero || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const set = () => root.style.setProperty("--home-dock", `${Math.max(0, hero.offsetTop + hero.offsetHeight - 28)}px`);
    dockObserver.current = new ResizeObserver(set);
    dockObserver.current.observe(hero);
    set();
  }, []);
  // Removed together with the photo, in a layout effect: later, it made the tap
  // that opened a business page wait for that restyle once more.
  useLayoutEffect(() => () => {
    dockObserver.current?.disconnect();
    document.documentElement.style.removeProperty("--home-dock");
  }, []);

  return (
    /* 01 · HERO — full-bleed IMG-02 + --scrim-ink. `relative` and deliberately
       WITHOUT z-index/isolate — see the component docblock. */
    <>
    <section
      ref={heroRef}
      className="relative w-full"
      aria-label={t("home.hero.main_label")}
      data-testid="home-hero"
    >
      <link rel="expect" href={`#${HERO_END_ID}`} blocking="render" />
      {/* Photo + scrim LAYER — pinned behind the flow content, and the only
          thing that clips (the ≤1.06 Ken Burns drift needs inset -5% room). */}
      <div className="absolute inset-0 z-0 overflow-hidden" aria-hidden="true">
        <div
          // MEH-2850: both images are CSS variables and the classes pick one —
          // an inline background-image would outrank any class, so the phone
          // copy could never apply. ≥640px: the same w_1920 url as before.
          // The phone class is gated on <html lang="he"> (layout.js sets it per
          // locale), so /en never matches it and keeps --hero-bg.
          className="kenburns-right absolute [background-image:var(--hero-bg)] max-[639px]:[html[lang=he]_&]:[background-image:var(--hero-phone)]"
          data-testid="hero-image-layer"
          // CSS custom properties are not in React's CSSProperties type.
          style={/** @type {import("react").CSSProperties} */ ({
            inset: "-5%",
            "--hero-bg": `url(${HERO_IMAGE})`,
            "--hero-phone": `url(${HERO_PHONE_IMAGE})`,
            backgroundSize: "cover",
            backgroundPosition: "center",
            backgroundRepeat: "no-repeat",
          })}
        />
        {/* --scrim-ink (globals.css) — warm-ink bottom band. */}
        <div className="scrim-ink absolute inset-0" />
        {/* Additive darkness floor for the headline — see HEADLINE_SCRIM above.
            Sits over `.scrim-ink` so the bottom band keeps its own weight. */}
        <div className="absolute inset-0" style={{ backgroundImage: HEADLINE_SCRIM }} />
      </div>

      {/* Flow content — this is what DEFINES the band height. `justify-end`
          keeps the bottom-anchored composition; min-h is a FLOOR, so a short
          phone still gets some photo above the title. MEH-3080 (11/12): the
          phone floor went from clamp(240px,36svh,290px) with pt-20 to
          ~20svh with pt-5, so the businesses list starts on the first screen
          of a 390×844 phone (e2e/flows/01-home-load.spec.ts measures it). */}
      <div className="relative flex flex-col min-h-[148px] md:min-h-[210px] justify-center pt-3 pb-9 md:py-8">
        {/* The logo at the top of the page. It leaves with the photo, and the
            row's own flower comes in as the bar docks (globals.css «home
            logo»), so there is always one logo and never two. */}
        <div data-home-photo-logo className="relative mb-1 hidden justify-start px-4" data-testid="home-photo-logo" aria-hidden="true">
          <span className="relative block shrink-0">
            <span className="absolute -inset-10" style={{ backgroundImage: MARK_SCRIM }} />
            <SeedMark size={36} variant="dark" className="relative" />
          </span>
        </div>

        {/* Text — centered at every width (Sapir 11/12, MEH-3080). */}
        <div className="relative px-4 md:px-12 text-white">
          {/* Move the two lines together. A separate title translation crossed
              the subtitle on WebKit. Both stay visible before hydration. */}
          <FadeInSection
            immediate
            fade={false}
            y={0}
            duration={0.64}
            ease={EASE_QUART}
            className="max-w-2xl mx-auto text-center"
          >
            <PageTitle kind="hero" tone="onDark" className="max-w-[18ch] mx-auto">
              {t("home.hero.title")}
            </PageTitle>
            {/* MEH-3080 (11/12): the line that says what the site is comes
                right under the title, at every hour, Friday too. */}
            <p className="mt-2 md:mt-3 text-sm md:text-body-lg text-green-50" data-testid="hero-value-line">
              {t("home.hero.subtitle")}
            </p>
          </FadeInSection>
        </div>

        {/* The render-blocking target (HERO_END_ID above): the last thing
            the band parses. Empty and hidden, it takes no space. */}
        <span id={HERO_END_ID} hidden />
      </div>
    </section>
    {/* The phone search bar (Sapir 15/12): the SAME component the header
        renders on every other page. It starts here, under the title, and its
        slot is sticky, so it rises with the page and docks at the top, where
        the header row is (the iOS search-in-navigation-bar pattern). CSS
        only: no scroll listener, nothing moves in layout. The header leaves
        its own copy out on home. py-2 + h-11 + 1px hairline = the header's
        61px row. */}
    <div data-home-search-entry
      // Sapir 15/12: it opens half over the photo's lower edge (Booking,
      // Expedia), a floating card; the page band behind it appears only once
      // it has docked (globals.css «home search band», scroll-driven).
      data-top-bar="always"
      className="sticky top-0 z-header -mt-7 mb-1 w-full border-b border-transparent px-4 py-2 md:hidden">
      {/* Once docked the row is the header row of every other page: flower,
          then search. Before that the search has the row to itself, centred,
          and the logo is on the photo (Sapir 25/12, MEH-4821). Where scroll
          timelines are missing the flower stays in the row from the start, on
          a round surface that keeps it readable over the photo. The cart that
          closed this row is in the bottom bar. */}
      <div className="mx-auto flex max-w-md items-center">
        <Link prefetch={false} href="/" aria-label={t("nav.footer.brand_aria")} data-testid="home-hero-brand-mark"
          data-home-row-logo onClick={scrollHomeToTop}
          className="focus-ring me-2 inline-flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface">
          <SeedMark size={32} className="theme-light-only" />
          <SeedMark size={32} variant="dark" className="theme-dark-only" />
        </Link>
        <DiscoverySearchBar
          {...bar}
          locationTestId="home-entry-location"
          searchTestId="home-search-entry"
          searchLabel={t("nav.search_label")}
          searchAriaLabel={`${t("nav.search_label")} · ${t("home.search.sr_label")}`}
          filterTestId="home-hero-filter-button"
          className={`${bar.className} min-w-0 flex-1`} />
        {/* The map and the assistant, in the place every page has them (Header.jsx). */}
        <HeaderMapLink className="ms-[4px]" />
        <AssistantButton className={`ms-[4px] ${YIELDS_TO_MAP}`} />
      </div>
    </div>
    {/* From md up: the SAME bar, city · search · filter (Sapir 22/12). The
        desktop used to open with a search alone and keep city and «סינון» in
        a row of their own under it, which pushed the categories down and left
        the page on scroll. It opens centred, half over the photo's lower edge,
        and its slot is sticky: it docks in the header's centre column, where
        every other page has its search, and city and filter stay with it. Its
        width is that column: at most 34rem, and the row minus its page-column
        padding, two gaps and two 8rem sides (22rem; Header.jsx). From lg the
        34rem is always the smaller. */}
    <div data-home-search-entry-desktop
      data-top-bar="always"
      className="pointer-events-none sticky top-3 z-header -mt-6 mb-4 hidden w-full md:block">
      <div className="pointer-events-auto relative mx-auto w-[min(34rem,calc(100%-22rem))]">
        <DiscoverySearchBar wide {...bar}
          locationTestId="home-bar-location"
          searchTestId="home-search-entry-desktop"
          searchLabel={t("home.search.sr_label")}
          filterTestId="home-filters-button" />
        {/* Where the grid's «סינון» panel opens from lg up (FilterSheet). */}
        <div id={DISCOVERY_FILTER_ANCHOR_ID} className="absolute inset-x-0 bottom-0" />
      </div>
    </div>
    </>
  );
}
