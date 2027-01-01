// @ts-check
"use client";

import { useEffect, useRef, useState } from "react";
// MEH-2836: the same overflow signal ChipScrollRow uses for its edge fades.
import useScrollAffordance, { ScrollArrows } from "@/hooks/useScrollAffordance";
import { useLocale } from "next-intl";
import { scrollBehavior } from "@/lib/reduced-motion";
import { languageOf } from "@/i18n/languages";

// MEH-2836: ChipScrollRow's mask depths (MEH-1572), same approach — a CSS
// mask (.chip-scroll-fade-mask in globals.css) whose edge is transparent only
// on a side that has hidden tabs, so the bar shows it scrolls.
const START_FADE_PX = 12;
const END_FADE_PX = 48;

/**
 * Sticky in-page section anchor-nav (a row of underline tabs). Each tab is a real
 * `<a href="#id">` — keyboard-reachable, and it still jumps with JS off. The
 * landing offset is the TARGET's own `scroll-margin-top` (no JS offset math);
 * `--section-nav-h` (globals.css) is this bar's height, so those scroll-margins
 * can clear it; this component replaces it on :root when the real bar differs
 * (larger text), the same way Header.jsx publishes `--chrome-top`.
 *
 * Data gating is the caller's: items with `show: false` render no pill, and a
 * row with nothing to show renders nothing at all.
 *
 * Active pill: IntersectionObserver over the target sections (no scroll-spy
 * library). `aria-current="true"` marks it. prefers-reduced-motion → instant
 * jump instead of a smooth scroll.
 *
 * `stickyTop` is the CSS `top` the bar sticks at. The default clears the site
 * header.
 *
 * @param {{ items: Array<{id: string, label: string, show?: boolean}>,
 *           ariaLabel: string, className?: string, stickyTop?: string }} props
 */
export default function SectionAnchorNav({ items, ariaLabel, className = "", stickyTop = "var(--chrome-top, 82px)" }) {
  const visible = items.filter((item) => item.show !== false);
  const ids = visible.map((item) => item.id);
  const idsKey = ids.join("|");

  const [activeId, setActiveId] = useState(null);
  const navRef = useRef(null);
  // MEH-2836: the hook owns the row ref (rowRef is the same object) and
  // reports whether tabs are hidden past either edge.
  const affordance = useScrollAffordance();
  const { scrollRef: rowRef, canScrollStart, canScrollEnd } = affordance;
  // .chip-scroll-fade-mask's gradient runs `to left`: its --chip-fade-start
  // stop is the physical RIGHT edge. The row follows the page's
  // direction (/en is LTR, where the start is the LEFT edge), so the two depths
  // swap sides there. ChipScrollRow does the same.
  const isRtl = languageOf(useLocale()).dir === "rtl";
  const startPx = canScrollStart ? START_FADE_PX : 0;
  const endPx = canScrollEnd ? END_FADE_PX : 0;
  /** @type {import("react").CSSProperties & Record<`--${string}`, string>} */
  const fadeVars = {
    "--chip-fade-start": `${isRtl ? startPx : endPx}px`,
    "--chip-fade-end": `${isRtl ? endPx : startPx}px`,
  };
  const pillRefs = useRef(new Map());

  // Publish the bar's live height for the targets' scroll-margin-top, but only
  // when it is not the height globals.css already gives: a change on <html>
  // restyles every element, and on a business page that work was part of the
  // wait after the tap that opened it. The observer answers by itself before
  // the first paint, so nothing here forces an extra measurement.
  // MEH-4547: shown at every width now, so the height is always real.
  useEffect(() => {
    const el = navRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const root = document.documentElement;
    const ro = new ResizeObserver(() => {
      const height = Math.round(el.getBoundingClientRect().height);
      if (height === BAR_HEIGHT) root.style.removeProperty("--section-nav-h");
      else root.style.setProperty("--section-nav-h", `${height}px`);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--section-nav-h");
    };
  }, [idsKey]);

  // Active section: the first section (in page order) inside a band near the
  // top of the viewport (25%–35% of its height).
  // MEH-3006: when none is in the band, the reader is either between two
  // tabbed sections or in a section that has no tab (recipes, events). The
  // last answer used to stand, so scrolling UP from reviews into the recipes
  // left «ביקורות» underlined over the recipes. Now: if the last tabbed
  // section above the band has fully ended above it too, no tab is current.
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return undefined;
    const targets = ids.map((id) => document.getElementById(id)).filter(Boolean);
    if (targets.length === 0) return undefined;
    const inBand = new Map();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) inBand.set(entry.target.id, entry.isIntersecting);
        const first = ids.find((id) => inBand.get(id));
        if (first) {
          setActiveId(first);
          return;
        }
        const place = outsideSections(targets);
        if (place === "gap") setActiveId(NO_ACTIVE);
        // Above every section, as after a jump back to the top: the first tab,
        // as when the page opened. The last answer left the row at its end.
        else if (place === "before") setActiveId(null);
      },
      { rootMargin: `-${BAND_TOP * 100}% 0px -65% 0px`, threshold: 0 },
    );
    targets.forEach((el) => io.observe(el));
    return () => io.disconnect();
    // idsKey stands for `ids` (a fresh array each render).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- idsKey stands for ids, a new array each render
  }, [idsKey]);

  // From a part with no tab, a jump to the top crosses no section, so the
  // observer above says nothing. This one hears the first section leave the
  // part of the page from the band upward.
  useEffect(() => {
    if (activeId !== NO_ACTIVE || typeof IntersectionObserver === "undefined") return undefined;
    const first = ids.map((id) => document.getElementById(id)).find(Boolean);
    if (!first) return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.at(-1)?.isIntersecting) setActiveId(null);
      },
      { rootMargin: `${ALL_ABOVE_PX}px 0px -${(1 - BAND_TOP) * 100}% 0px`, threshold: 0 },
    );
    io.observe(first);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- idsKey stands for ids, a new array each render
  }, [activeId, idsKey]);

  const effectiveActive =
    activeId === NO_ACTIVE ? null : ids.includes(activeId) ? activeId : ids[0];

  // Keep the active pill inside the (horizontally scrolling) row. scrollBy on
  // the row only — never scrollIntoView, which would also move the page and
  // cancel a smooth scroll in progress. Visual-px delta, so RTL needs no sign
  // handling.
  useEffect(() => {
    const row = rowRef.current;
    const pill = pillRefs.current.get(effectiveActive);
    if (!row || !pill || typeof row.scrollBy !== "function") return;
    const r = row.getBoundingClientRect();
    const p = pill.getBoundingClientRect();
    let delta = 0;
    if (p.left < r.left) delta = p.left - r.left;
    else if (p.right > r.right) delta = p.right - r.right;
    if (delta !== 0) row.scrollBy({ left: delta, behavior: scrollBehavior() });
  }, [effectiveActive, rowRef]);

  if (visible.length === 0) return null;

  function onPillClick(event, id) {
    const target = document.getElementById(id);
    if (!target) return; // let the native anchor do whatever it can
    event.preventDefault();
    target.scrollIntoView({
      behavior: scrollBehavior(),
      block: "start",
    });
    setActiveId(id);
  }

  return (
    <nav
      ref={navRef}
      aria-label={ariaLabel}
      data-testid="section-anchor-nav"
      style={{ top: stickyTop }}
      // MEH-2593: the page's own cream (not a white band) under a hairline,
      // so the bar reads as part of the page rather than a separate strip.
      // Opaque: at /95 the text scrolling underneath showed through.
      data-top-bar="always"
      data-solid-under-header=""
      className={`sticky z-30 bg-background border-b border-primary/15 ${className}`}
    >
      {/* A mouse cannot swipe the row: the same arrows as the chip rows. */}
      <ScrollArrows affordance={affordance} />
      <div
        ref={rowRef}
        data-testid="section-nav-row"
        className="flex gap-1 overflow-x-auto scrollbar-hide min-w-0 snap-x snap-proximity scroll-pe-12 [@media(hover:hover)]:scroll-ps-10 chip-scroll-fade-mask"
        style={fadeVars}
      >
        {visible.map(({ id, label }) => {
          const active = id === effectiveActive;
          return (
            // eslint-disable-next-line design-system/no-html-anchor -- in-page section pill (#id) with its own ref for scroll-into-view, stays <a> (ui/ExternalLink doc)
            <a
              key={id}
              ref={(el) => {
                if (el) pillRefs.current.set(id, el);
                else pillRefs.current.delete(id);
              }}
              href={`#${id}`}
              onClick={(e) => onPillClick(e, id)}
              aria-current={active ? "true" : undefined}
              data-testid={`section-nav-pill-${id}`}
              // MEH-2593: underline tabs (Google Maps / Airbnb place pages) in
              // place of the boxed ChipScrollRow pills — text only, the active
              // tab is green with a bar under it. min-h-[48px] keeps the touch
              // target; pt-[3px] balances the 3px bottom border so the label
              // stays optically centred. MEH-4467: a 360px phone gets 10px
              // sides, so the business page's four tabs fit without a swipe.
              className={`inline-flex items-center whitespace-nowrap px-3 max-[374px]:px-2.5 pt-[3px] min-h-[48px] text-base font-semibold border-b-[3px] transition shrink-0 snap-start focus-ring-inset ${
                active
                  ? "text-primary border-primary"
                  : "text-fg-muted border-transparent hover:text-text"
              }`}
            >
              {label}
            </a>
          );
        })}
      </div>
    </nav>
  );
}

// The bar's height at the default text size: 48px pills and the 1px line under
// them. `--section-nav-h` in globals.css holds the same number.
const BAR_HEIGHT = 49;
// MEH-3006: the active band's top edge, as a fraction of the viewport height
// (the IntersectionObserver rootMargin above is built from it).
const BAND_TOP = 0.25;
// activeId value for "the reader is in a part of the page that has no tab".
const NO_ACTIVE = "__none__";
// Higher than any page, so a section scrolled past still counts as reached.
const ALL_ABOVE_PX = 1000000;

/**
 * Where the active band is when no tabbed section crosses it.
 * "gap": the last section that starts above the band also ENDS above it, i.e.
 * the reader is in content no tab names. "before": every section is below the
 * band. null: neither (a section runs through it, or nothing is laid out).
 * @param {HTMLElement[]} targets  the tabbed sections, in page order
 * @returns {"gap" | "before" | null}
 */
function outsideSections(targets) {
  if (typeof window === "undefined") return null;
  const bandTop = window.innerHeight * BAND_TOP;
  // A section that is not laid out (display:none, an empty wrapper) measures
  // 0/0 and would read as "ended above the band" — skip it.
  const rects = targets
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.bottom - r.top > 0);
  if (rects.length === 0) return null;
  const last = rects.filter((r) => r.top < bandTop).at(-1);
  if (!last) return "before";
  return last.bottom < bandTop ? "gap" : null;
}
