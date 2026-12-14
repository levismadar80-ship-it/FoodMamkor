// @ts-check
"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { CaretDown, MagnifyingGlass, MapPin } from "@phosphor-icons/react";
import { useSearchExamples, useRotatingSearchExample } from "@/lib/use-search-examples";
import { useDiscoveryToolbarState } from "@/lib/mobile-discovery-toolbar";
import DiscoveryFilterButton from "@/components/DiscoveryFilterButton";
import Pressable from "@/components/ui/Pressable";
import FadeInSection from "@/components/FadeInSection";
import { useTranslations } from "next-intl";
import { HERO_IMAGE, HERO_IMAGE_SET_PHONE, HERO_IMAGE_SET_NARROW } from "@/lib/home-hero-image";

// The values data-greeting can take (lib/prehydration-flags-inline.js);
// HomeGreetingBeforePaint.test.jsx holds the two lists equal.
export const GREETING_KEYS = ["morning", "afternoon", "evening", "shana_tova", "chag", "chanuka", "purim", "tu_bishvat"];

// MEH-4519: the URLs live in lib/home-hero-image.js (the server page preloads them).
export { HERO_IMAGE, HERO_IMAGE_SET_PHONE };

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
 *     accent-coloured mark above the fold. (ADR-046, 12/12: the band's own
 *     sentence, `home.trust.lead`, now sits in the hero under the value line
 *     as plain text with no seal, and the band below is gone, so nothing is
 *     said twice.)
 *   · the how-it-works text link. The block it pointed at (`#how-it-works`)
 *     was itself removed from home in MEH-2441, so there is no anchor left.
 * Neither the removed copy nor its message keys are quoted anywhere in this
 * file ON PURPOSE: the ticket's absence assertions are greps, and a comment
 * naming the string would answer 1 forever and hide a real regression.
 * The second gold seal above the fold — the Header's desktop trust strip
 * (`Header.jsx:225`) — is deliberately NOT touched here: that is MEH-1692, at a
 * different risk tier.
 */
/** @param {{ locale?: string, discoveryEntry?: {city?: string|null, near?: boolean, loading?: boolean, fulfillment?: string, onPick: () => void, onMode: (mode: "all"|"delivery"|"pickup"|"both") => void} }} props */
export function HomeHero({ locale = "he", discoveryEntry = undefined } = {}) {
  const t = useTranslations();
  const searchEntryLabel = locale === "he" ? "חפשו מוצר או בית עסק" : "Search for a product or business";
  const heroSearchRef = useRef(null);
  const [inView, setInView] = useState(true);
  const [searchFocused, setSearchFocused] = useState(false);
  const toolbar = useDiscoveryToolbarState("/");
  const examples = useSearchExamples(t);
  const example = useRotatingSearchExample(examples, { paused: !inView || searchFocused || toolbar?.open });

  useLayoutEffect(() => {
    const node = heroSearchRef.current;
    const header = document.querySelector("[data-home-search-header] [data-chrome-track]");
    if (!node || !header || typeof IntersectionObserver === "undefined") return;
    const media = window.matchMedia("(max-width: 767px)");
    let observers = [];
    let frame = 0;
    let known = false;
    const hold = 8;
    const sync = () => {
      if (!media.matches) { setInView(false); return; }
      if (!node.getClientRects().length) return;
      const height = Math.round(header.getBoundingClientRect().height);
      const bottom = node.getBoundingClientRect().bottom;
      if (!known) {
        known = true;
        setInView(bottom > height);
      } else if (bottom <= height - hold) setInView(false);
      else if (bottom >= height + hold) setInView(true);
    };
    const afterRestore = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        sync();
      });
    };
    const measure = () => {
      for (const observer of observers) observer.disconnect();
      observers = [];
      sync();
      if (!media.matches) return;
      const height = Math.round(header.getBoundingClientRect().height);
      for (const inset of [height - hold, height + hold]) {
        // Read current geometry, not the entry from a prior history view.
        const observer = new IntersectionObserver(afterRestore, { rootMargin: `-${Math.max(0, inset)}px 0px 0px 0px` });
        observer.observe(node);
        observers.push(observer);
      }
    };
    const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    resize?.observe(header);
    media.addEventListener?.("change", measure);
    // WebKit can restore scroll after the route commits and skip across both
    // intersection thresholds in one frame, including on a cached pageshow.
    window.addEventListener("scroll", afterRestore, { passive: true });
    window.addEventListener("popstate", afterRestore);
    window.addEventListener("pageshow", afterRestore);
    measure();
    return () => {
      for (const observer of observers) observer.disconnect();
      resize?.disconnect();
      media.removeEventListener?.("change", measure);
      window.removeEventListener("scroll", afterRestore);
      window.removeEventListener("popstate", afterRestore);
      window.removeEventListener("pageshow", afterRestore);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    /* 01 · HERO — full-bleed IMG-02 + --scrim-ink. `relative` and deliberately
       WITHOUT z-index/isolate — see the component docblock. */
    <>
    <section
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
          // set could never apply. ≥640px: the same w_1920 url as before.
          // The phone class is gated on <html lang="he"> (layout.js sets it per
          // locale), so /en never matches it and keeps --hero-bg.
          className="kenburns-right absolute [background-image:var(--hero-bg)] max-[639px]:[html[lang=he]_&]:[background-image:var(--hero-phone)] max-[420px]:[html[lang=he]_&]:[background-image:var(--hero-narrow)]"
          data-testid="hero-image-layer"
          // CSS custom properties are not in React's CSSProperties type.
          style={/** @type {import("react").CSSProperties} */ ({
            inset: "-5%",
            "--hero-bg": `url(${HERO_IMAGE})`,
            "--hero-phone": HERO_IMAGE_SET_PHONE,
            // MEH-4519: ≤420px, the centred 4:3 of the same frame (lib/home-hero-image.js).
            "--hero-narrow": HERO_IMAGE_SET_NARROW,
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
        <div className="relative mb-1 flex justify-start px-4 md:hidden" data-testid="home-photo-logo" aria-hidden="true">
          <span aria-hidden="true" data-testid="home-hero-brand-mark" data-logo-he-seed="" data-logo-on-photo=""
            className="block h-9 w-[26px] shrink-0" />
        </div>

        {/* Text — centered at every width (Sapir 11/12, MEH-3080). */}
        <div className="px-4 md:px-12 text-white">
          <div className="max-w-2xl mx-auto text-center">
            {/* MEH-788: above-the-fold hero content must NOT gate visibility on
                a JS opacity reveal — SSR renders it visible; the y-slide is a
                pure enhancement (if the enter anim never runs, text still shows).
                Desktop H1 capped at 60px inline (the token pipeline is generated
                from docs/DESIGN.md and can't carry a clamp()). */}
            <FadeInSection
              as="h1"
              immediate
              fade={false}
              y={40}
              duration={0.64}
              ease={EASE_QUART}
              className="font-headline-display font-black leading-tight text-[clamp(28px,8vw,52px)] md:text-[clamp(40px,4.5vw,60px)] max-w-[18ch] mx-auto"
              style={{ lineHeight: 1.12 }}
            >
              {t("home.hero.title")}
            </FadeInSection>
            {/* MEH-3080 (11/12): the line that says what the site is comes
                right under the title, at every hour, Friday too. */}
            <p className="mt-2 md:mt-3 text-sm md:text-body-lg text-green-50" data-testid="hero-value-line">
              {t("home.hero.subtitle")}
            </p>
          </div>
        </div>

        {/* The render-blocking target (HERO_END_ID above): the last thing
            the band parses. Empty and hidden, it takes no space. */}
        <span id={HERO_END_ID} hidden />
      </div>
    </section>
    <div ref={heroSearchRef} data-home-search-entry data-search-in-view={String(inView)}
      className="relative z-[1] mx-auto -mt-5 mb-2 w-full max-w-md px-4 md:hidden">
      <div className="flex flex-col gap-1 rounded-2xl border border-border bg-surface p-1.5 shadow-sm">
      {discoveryEntry && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1" data-testid="home-discovery-entry-scope">
          <Pressable type="button" data-testid="home-entry-location" aria-haspopup="dialog" onClick={discoveryEntry.onPick}
            className="focus-ring flex min-h-11 min-w-0 items-center gap-2 rounded-xl px-2 text-start text-sm font-semibold text-text hover:bg-background-alt">
            <MapPin size={17} aria-hidden="true" className="shrink-0 text-primary" />
            <span className="min-w-0 truncate">{discoveryEntry.loading ? t("home.location.searching") : discoveryEntry.city || (discoveryEntry.near ? t("home.location.near_me") : t("home.location.choose_locality"))}</span>
            <CaretDown size={12} aria-hidden="true" className="ms-auto shrink-0 text-fg-muted" />
          </Pressable>
          <label className="relative inline-flex min-w-0 items-center">
            <span className="sr-only">{t("home.location.fulfillment_mode")}</span>
            <select data-testid="home-entry-fulfillment" value={discoveryEntry.fulfillment}
              onChange={event => discoveryEntry.onMode(/** @type {"all"|"delivery"|"pickup"|"both"} */ (event.target.value))}
              className="focus-ring min-h-11 max-w-[9rem] appearance-none rounded-xl bg-background-alt py-1 ps-2.5 pe-7 text-sm font-medium text-primary">
              <option value="all">{t("home.location.fulfillment_all")}</option>
              <option value="delivery">{t("home.location.fulfillment_delivery")}</option>
              <option value="pickup">{t("home.location.fulfillment_pickup")}</option>
              {discoveryEntry.fulfillment === "both" && <option value="both">{t("home.location.fulfillment_both")}</option>}
            </select>
            <CaretDown size={12} aria-hidden="true" className="pointer-events-none absolute end-2 text-primary" />
          </label>
        </div>
      )}
      <div className="flex items-center gap-1.5">
      <Pressable
        type="button"
        aria-haspopup="dialog"
        aria-label={searchEntryLabel}
        onFocus={() => setSearchFocused(true)}
        onBlur={() => setSearchFocused(false)}
        data-testid="home-search-entry"
        onClick={(event) => window.dispatchEvent(new CustomEvent("home:open-search", { detail: event.currentTarget }))}
        className="focus-ring flex min-h-12 min-w-0 flex-1 items-center justify-between gap-2 rounded-full border border-border bg-surface py-1 ps-4 pe-1.5 text-start text-sm font-medium text-text shadow-sm"
      >
        <span className="flex min-w-0 flex-col">
          <span className="truncate">{searchEntryLabel}</span>
          <span aria-hidden="true" className="truncate text-xs font-normal text-fg-muted" data-testid="home-search-example">{example}</span>
        </span>
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-action-primary text-white">
          <MagnifyingGlass size={19} weight="bold" aria-hidden="true" />
        </span>
      </Pressable>
      <DiscoveryFilterButton toolbar={toolbar} testId="home-hero-filter-button" reserve />
      </div>
      </div>
    </div>
    </>
  );
}
