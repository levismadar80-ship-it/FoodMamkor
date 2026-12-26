// @ts-check
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check } from "@phosphor-icons/react";
import useScrollAffordance, { ScrollArrows } from "@/hooks/useScrollAffordance";
import { useChipCopy } from "@/lib/use-chip-copy";
import Pressable from "@/components/ui/Pressable";
import { DISCOVERY_CHIP, DISCOVERY_CHIP_IDLE, DISCOVERY_CHIP_SELECTED } from "@/components/ui/discovery-chip";
import { scrollBehavior } from "@/lib/reduced-motion";
import { catInk } from "@/lib/category-ink";

// Firefox mouse wheels report deltaMode=DOM_DELTA_LINE (units = lines,
// ~3/notch) — normalize to px or the wheel-scroll crawls. 16px/line is
// the conventional equivalence.
const WHEEL_LINE_PX = 16;

// MEH-3780: some engines (old crawlers, Sentry JAVASCRIPT-NEXTJS-14 on
// /producers) give elements no scrollTo / scrollBy. Optional chaining guards
// the element, not the method — fall back to scrollLeft instead of throwing.
/** @param {HTMLElement} el @param {number} left */
function scrollRowTo(el, left) {
  if (typeof el.scrollTo === "function") el.scrollTo({ left, behavior: "instant" });
  else el.scrollLeft = left;
}
/** @param {HTMLElement} el @param {number} delta */
function scrollRowBy(el, delta) {
  if (typeof el.scrollBy === "function") el.scrollBy({ left: delta });
  else el.scrollLeft += delta;
}

// MEH-1545/MEH-1572: the row's trailing NON-CONTENT scroll extent while the
// end spacer is mounted — the w-12 spacer (48px, fade clearance) + its gap-2
// (8px). These flex children inflate scrollWidth, so at viewport widths where
// every chip fits, maxScroll still landed at ~50px and useScrollAffordance
// grew a lone "phantom" arrow over the empty end of the row (Sapir QA 26/07).
// Declared to the hook so affordance only fires on REAL chip overflow.
// MEH-1572 dropped the two w-px sentinels (65 → 56) and made the spacer
// itself conditional, so this is passed as 0 while the spacer is absent —
// the two states are mutually consistent (see END_SPACER note below).
// Keep in sync with the spacer width at the bottom of the JSX.
const TRAILING_FILLER_PX = 56;

// MEH-1572: edge-fade depths, now cut into the scroller with a CSS mask
// instead of painted gradient overlays. Same visual depths the MEH-1314 /
// MEH-1340 overlays used (w-3 start, w-12 end) so the overflow state is
// pixel-unchanged; the mask is transparent, so it reveals ANY surface behind
// it and no caller has to declare its background colour.
const START_FADE_PX = 12;
const END_FADE_PX = 48;

// MEH-2199 chunk 1: ArrowLeft = next, ArrowRight = prev. The VISUAL mapping for
// Hebrew reading order, and the same one Lightbox.jsx:58 and
// hooks/useTabsKeyboard.js:35 use, so a keyboard user meets one convention
// across the site (the arrow-mirroring exception of .claude/rules/rtl.md).
const CHIP_ARROW_DELTA = { ArrowLeft: 1, ArrowRight: -1 };
// /en runs left to right, so the same two keys swap there.
const CHIP_ARROW_DELTA_LTR = { ArrowLeft: -1, ArrowRight: 1 };

// MEH-3911: the row snaps (snap-proximity, snap-start on every chip). A
// "nearest" landing for a chip cut off at the END edge is then re-snapped to
// the closest chip START — often the chip before it — which can leave the
// picked chip partly past the end edge (measured 27/11 at 393px: «מאפים
// וקינוחים» 1px out). Aligning the chip's own start is its own snap position,
// so no neighbour can win; at the far end the browser clamps to max scroll,
// where the end spacer clears the last chip. "Past the end" counts the
// scroll-pe-12 zone too: a chip under the end fade would also be moved by
// "nearest" and re-snapped the same way.
function chipPastEndEdge(chip) {
  const row = chip.closest('[role="toolbar"]');
  if (!row) return false;
  const c = chip.getBoundingClientRect();
  const r = row.getBoundingClientRect();
  const style = getComputedStyle(row);
  const pad = Number.parseFloat(style.scrollPaddingInlineEnd) || 0;
  return style.direction === "rtl" ? c.left < r.left + pad : c.right > r.right - pad;
}

/**
 * Scrollable chip row for filter bars.
 *
 * variant="category" — MULTI-select (MEH-1465). Callers pass EITHER the
 *   legacy single-key `activeKey` string (length-1 selection — /events + the
 *   pre-1465 rows) OR an `activeKeys` Set of the selected category keys. Both
 *   normalise to one Set internally. A selected chip is solid brand green
 *   with a ✓ in place of its glyph. "כל" is the reset sentinel.
 *
 * variant="toggle" — boolean; any combination can be active.
 *   activeKeys: object { chipKey: boolean }.
 *
 * Active chips are scrolled into view on mount and whenever activation
 * changes — keeps the user's current selection visible even when the
 * row overflows.
 *
 * Inline-start + inline-end edge fades signal the row is scrollable.
 * MEH-1340 made them DYNAMIC (each side shows only while content is hidden
 * past it). MEH-1572 changed HOW they are drawn: instead of two absolutely
 * positioned divs painted with the caller's background colour, the scroller
 * carries a `mask-image` whose edges are transparent. A mask reveals
 * whatever is actually behind the row, so the same component works on the
 * cream surfaces (/, /producers, /events, /map) and on white with no
 * per-caller colour — the `fadeBg` prop it needed is gone. (The prop was a
 * standing drift hazard: its default was #ffffff while every real caller
 * passed the cream #F5F0E8, and a white fade over cream reads as a clip
 * rather than a fade — MEH-1019/MEH-1108.)
 *
 * INLINE-START GUTTER (MEH-1572): the row sits flush with its section
 * container's inline-start edge — inset 0, `ps-0` / `scroll-ps-0` — so the
 * first chip lines up with the heading above it on / and /producers. This
 * is THE shared inset value; the micro-labels in ProducersClient align to
 * the same 0 (they used to carry a stray ms-1). Before this, three
 * different offsets stacked in one column: scroller ps-4 (16px), labels
 * ms-1 (4px), headings at 0 — read as dead space at the start of the row.
 *
 * END SPACER (MEH-1572): the w-12 spacer exists because padding-inline-end
 * is excluded from scrollWidth, so only a real flex child reserves that
 * scroll extent. It now renders ONLY when the row actually overflows —
 * a non-overflowing row carries zero trailing dead space (and cannot grow
 * phantom scroll extent out of its own filler). `scroll-pe-12` stays as the
 * scrollIntoView clearance mechanism either way (for a chip past the end
 * edge the row's snapping can undo it, so that case scrolls to "start" —
 * MEH-3911, `chipPastEndEdge`).
 *
 * MEH-1383: desktop-pointer (hover:hover + pointer:fine) devices also get
 * round edge scroll-arrow buttons above the fades. Touch devices render
 * zero extra DOM. Vertical wheel over the row translates to horizontal
 * scroll (desktop only), passing through at the edges.
 *
 * AFFORDANCE AUTHORITY (MEH-1391 trade resolved by MEH-1572): fades,
 * arrows AND the end spacer all read ONE signal — useScrollAffordance's
 * scroll+ResizeObserver math. The MEH-1340 IntersectionObserver sentinels
 * that used to own the fades independently are deleted. They could not tell
 * "real chip overflow" from "only my own trailing spacer is off-screen",
 * which is the bug class MEH-1545 hit on the arrow side; sharing the hook's
 * filler-discounted math fixes both at once.
 *
 * @param {{ chips: object[], variant?: string, activeKey?: string, activeKeys?: Set<string> | Record<string, boolean>, onChipClick?: (key: string) => void, className?: string, leading?: import("react").ReactNode, leadingActive?: boolean, trailing?: import("react").ReactNode, trailingActive?: boolean, ariaLabel?: string }} props
 */
export default function ChipScrollRow({
  chips,
  variant = "toggle",
  activeKey,
  activeKeys = {},
  onChipClick,
  className = "",
  // MEH-3062: extra controls that ride the SAME scroller after the chips (the
  // /map phone row puts the promoted service chips here). They scroll, fade and
  // take the arrows / wheel with the row, but they are NOT part of the roving
  // tab stop below — only this component's own chips rove (data-roving-chip).
  leading = null,
  leadingActive = false,
  trailing = null,
  // MEH-3062: true while a control inside `trailing` is lit. The mount pin to
  // the inline-start would otherwise undo the caller's scroll to that control
  // (the pin re-runs one frame later, after the caller's effect).
  trailingActive = false,
  // MEH-4605: the toolbar's name when the row holds more than its variant's
  // kind (the /events row mixes date chips with the categories). Default: the
  // variant's own name.
  ariaLabel = undefined,
}) {
  // MEH-2748: registry chips arrive without words; a chip that already has a
  // label (DB category, city, translated "all") passes through untouched.
  const withChipCopy = useChipCopy();
  const t = useTranslations("map.chip_scroll");
  const chipRefs = useRef(new Map());
  // MEH-1391/MEH-1572: scrollRef + the ONE affordance signal (fades, arrows
  // and the end spacer all read it) come from the shared hook.
  // MEH-1545: declare the trailing spacer px so a row whose chips all fit
  // doesn't grow phantom affordance out of its own filler. MEH-1572: the
  // spacer is itself conditional, so the filler is only declared while it is
  // actually mounted — otherwise a fitting row would discount 56px it isn't
  // rendering and could never report overflow again once it lost the spacer.
  // MEH-4167: state, adjusted during render, instead of a ref written during
  // render (React Compiler skips a component that does that).
  const [spacerMounted, setSpacerMounted] = useState(false);
  const affordance = useScrollAffordance({
    trailingFillerPx: spacerMounted ? TRAILING_FILLER_PX : 0,
  });
  const { scrollRef, showArrows, canScrollStart, canScrollEnd, hasOverflow, rtl } = affordance;
  if (spacerMounted !== hasOverflow) setSpacerMounted(hasOverflow);
  const prevActiveKeysRef = useRef(null);

  // MEH-1465: normalise the category selection to one Set regardless of which
  // prop the caller passed — an `activeKeys` Set (multi-select) or the legacy
  // `activeKey` string (length-1). "all" is never a member: it is the reset
  // sentinel, styled separately (solid primary baseline / ghost when ≥1 active).
  const categorySet = useMemo(() => {
    if (variant !== "category") return null;
    if (activeKeys instanceof Set) return activeKeys;
    return new Set(activeKey && activeKey !== "all" ? [activeKey] : []);
  }, [variant, activeKeys, activeKey]);

  // A chip reads as "pressed" when it is the current active affordance:
  //   - toggle variant: its key is on in activeKeys
  //   - category chip:  its key is in the selected Set
  //   - "כל" reset:     nothing is selected (the baseline active state)
  function isActive(chip) {
    if (variant !== "category") return !!activeKeys[chip.key];
    if (chip.key === "all") return categorySet.size === 0;
    return categorySet.has(chip.key);
  }

  // MEH-2199 chunk 1 — the keyboard layer `role="toolbar"` (below) has promised
  // since MEH-1465 and never had. Before this, every chip was its own tab stop:
  // a filter row of 20 categories cost 20 presses to pass, and the arrow keys
  // did nothing at all.
  //
  // ROVING TABINDEX. One chip is tabbable; the arrows move within the row. The
  // stop follows, in order: whatever the user last arrowed to, else the first
  // ACTIVE chip (so Tab lands on the selection a returning user cares about),
  // else the first chip. A lit reset is no selection: where it ends the row
  // (home), stopping on it would scroll the row to its far end.
  const [rovedKey, setRovedKey] = useState(null);
  const rovedStillPresent = rovedKey !== null && chips.some((c) => c.key === rovedKey);
  const tabStopKey =
    (rovedStillPresent ? rovedKey : null) ??
    chips.find((c) => c.key !== "all" && isActive(c))?.key ??
    chips[0]?.key;

  // WHY THIS IS NOT `useTabsKeyboard` — the difference is behavioural, not
  // stylistic. That hook activates on move ("tabs with automatic activation",
  // its own docstring). These chips are TOGGLE buttons: arrowing across the row
  // would fire onChipClick per keystroke and rewrite the user's filter set on
  // the way past. A toolbar moves focus; Enter/Space (native on a <button>)
  // activates. `ChipScrollRowKeyboard.test.jsx` pins that apart explicitly, so
  // swapping in the tabs hook here goes red rather than shipping quietly.
  function onToolbarKeyDown(e) {
    // The DOM is the single authority for chip ORDER — a parallel array beside
    // the JSX would be a second owner of the same fact and would desync on any
    // reorder, silently (workflow.md Smell #1). Same reasoning as the hook.
    // MEH-3062: only this row's own chips — a `trailing` control is its own
    // tab stop and must not shift the index into `chips` below.
    const buttons = Array.from(e.currentTarget.querySelectorAll("button[data-roving-chip]"));
    const from = buttons.indexOf(e.target.closest?.("button"));
    if (from === -1) return;

    let to;
    // Object.hasOwn, not `in` — same defensive choice, and same honest caveat,
    // as hooks/useTabsKeyboard.js: the two are indistinguishable here today.
    const arrows = rtl ? CHIP_ARROW_DELTA : CHIP_ARROW_DELTA_LTR;
    if (Object.hasOwn(arrows, e.key)) {
      to = (from + arrows[e.key] + buttons.length) % buttons.length;
    } else if (e.key === "Home") {
      to = 0;
    } else if (e.key === "End") {
      to = buttons.length - 1;
    } else {
      // Everything else is left alone — no preventDefault. A handler that
      // swallowed the rest would break type-ahead and browser shortcuts and
      // would still pass an arrows-only suite.
      return;
    }

    e.preventDefault();
    buttons[to].focus();
    // Index into `chips`, not into a key read off the DOM: the button order and
    // `chips` order are the same list, and this keeps the roving state in the
    // component's own vocabulary.
    const nextKey = chips[to]?.key;
    if (nextKey !== undefined) {
      setRovedKey(nextKey);
      // Match the click/activation path's scroll behaviour (CI reviewer, #3186).
      // `.focus()` alone scrolls an off-screen chip into view INSTANTLY — the
      // browser's own auto-scroll — while every other route into this row uses
      // scrollIntoView({ behavior: "smooth" }). On the overflowing rows this is
      // aimed at (/map and /producers both overflow in practice) the difference
      // is a jump versus a glide for the same movement, which reads as two
      // different components. Calling it explicitly makes the keyboard path and
      // the pointer path agree.
      scrollChipIntoView(nextKey);
    }
  }

  function scrollChipIntoView(key) {
    const chip = chipRefs.current.get(key);
    if (!chip) return;
    const inline = chipPastEndEdge(chip) ? "start" : "nearest"; // MEH-3911
    chip.scrollIntoView({ behavior: scrollBehavior(), inline, block: "nearest" });
  }

  // On mount — if no chip is actively filtering, pin the scroll
  // container to its inline-start position (scrollLeft:0, which maps
  // to the RIGHT edge in RTL). When a specific chip IS active, skip
  // the reset and let scrollIntoView place it — avoids the
  // instant-to-0 then smooth-scroll flicker on URL-seeded state.
  // "all" counts as no active filter (it's the reset sentinel).
  //
  // MEH-2823: pin again when overflow APPEARS, not only on mount. On iOS,
  // WebKit re-snaps an RTL scroll-snap container to the wrong (far-left) end
  // after a layout — bugs.webkit.org/207826, still open. Our row gets exactly
  // that layout right after mount: the hook detects overflow and the end
  // spacer below mounts. A mount-only pin lost to the late re-snap, so
  // /favorites opened with «הכל» scrolled out of view. rAF lets the re-snap
  // land first. Never re-pin once the user has touched the row — the flag is
  // never reset on purpose: after a touch, where the row rests is hers.
  const userMovedRowRef = useRef(false);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const markMoved = () => {
      userMovedRowRef.current = true;
    };
    const events = ["pointerdown", "touchstart", "wheel", "keydown"];
    events.forEach((type) => el.addEventListener(type, markMoved, { passive: true }));
    return () => events.forEach((type) => el.removeEventListener(type, markMoved));
  }, [scrollRef]);

  useEffect(() => {
    const hasActiveFilter =
      variant === "category"
        ? categorySet.size > 0
        : Object.values(activeKeys).some(Boolean);
    if (hasActiveFilter || leadingActive || trailingActive || userMovedRowRef.current) return undefined;
    // Re-checks the touch flag: the deferred pin fires one frame later, and a
    // touch can land inside that frame on a slow device.
    const pinStart = () => {
      if (userMovedRowRef.current) return;
      if (scrollRef.current) scrollRowTo(scrollRef.current, 0);
    };
    // Synchronous pin keeps the pre-MEH-2823 mount behaviour (no one-frame
    // flash); the rAF pin runs after WebKit's post-layout re-snap.
    pinStart();
    const frame = requestAnimationFrame(pinStart);
    return () => cancelAnimationFrame(frame);
    // Mount + the overflow flip only — selection changes belong to the
    // scrollIntoView effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasOverflow]);

  // Category: scroll the LAST-ACTIVATED chip into view (MEH-1465 — mirrors the
  // toggle-variant diff below now that categories are multi-select). On mount,
  // pull the first already-selected chip in (URL-seeded state); on later changes
  // pull whichever key was just added to the Set.
  const prevCategorySetRef = useRef(null);
  useEffect(() => {
    if (variant !== "category") return;
    const prev = prevCategorySetRef.current;
    const keys = [...categorySet];
    const keyToScroll = prev === null ? keys[0] : keys.find((k) => !prev.has(k));
    if (keyToScroll) scrollChipIntoView(keyToScroll);
    prevCategorySetRef.current = categorySet;
  }, [variant, categorySet]);

  // On WebKit, adding the overflow spacer can re-snap an RTL row after
  // the initial active chip was scrolled into view. Re-align the URL-seeded
  // category once after that layout, but never override an interacted row.
  const initialCategoryOverflowAlignedRef = useRef(false);
  useEffect(() => {
    if (variant !== "category" || !hasOverflow || initialCategoryOverflowAlignedRef.current || categorySet.size === 0) return undefined;
    const key = categorySet.values().next().value;
    const frame = requestAnimationFrame(() => {
      if (userMovedRowRef.current) return;
      const chip = chipRefs.current.get(key);
      const row = scrollRef.current;
      if (!chip || !row) return;
      initialCategoryOverflowAlignedRef.current = true;
      const bounds = chip.getBoundingClientRect();
      const rail = row.getBoundingClientRect();
      const rtl = getComputedStyle(row).direction === "rtl";
      const delta = rtl ? bounds.right - rail.right : bounds.left - rail.left;
      if (Math.abs(delta) > 1) scrollRowTo(row, row.scrollLeft + delta);
    });
    return () => cancelAnimationFrame(frame);
  }, [variant, categorySet, hasOverflow, scrollRef]);

  // Toggle: scroll the newly activated chip into view. On mount, scroll to
  // the first already-active chip (e.g. pre-set from URL state).
  useEffect(() => {
    if (variant !== "toggle") return;
    const prev = prevActiveKeysRef.current;
    const keyToScroll =
      prev === null
        ? Object.keys(activeKeys).find((k) => activeKeys[k])
        : Object.keys(activeKeys).find((k) => activeKeys[k] && !prev[k]);
    if (keyToScroll) scrollChipIntoView(keyToScroll);
    prevActiveKeysRef.current = activeKeys;
  }, [variant, activeKeys]);

  // MEH-1383 bonus: vertical wheel over the row → horizontal scroll,
  // desktop-pointer only (showArrows = the hook's matchMedia gate).
  // Native listener because React's root-attached wheel handler is
  // passive — preventDefault would be ignored. At either edge the event
  // is left alone so the page keeps scrolling normally. Stays here (not
  // in the hook): ChipScrollRow-only behavior per MEH-1391 scope.
  useEffect(() => {
    const el = scrollRef.current;
    if (!showArrows || !el) return;
    const onWheel = (e) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const maxScroll = el.scrollWidth - el.clientWidth;
      if (maxScroll <= 0) return;
      const dy = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * WHEEL_LINE_PX : e.deltaY;
      // RTL: scrollLeft is 0 at inline-start and grows NEGATIVE toward
      // inline-end (Chrome/Firefox), hence Math.abs + negated delta. On /en
      // it grows positive.
      const scrolled = Math.abs(el.scrollLeft);
      const towardEnd = dy > 0;
      if (towardEnd ? scrolled >= maxScroll - 1 : scrolled <= 1) return;
      e.preventDefault();
      scrollRowBy(el, rtl ? -dy : dy);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [showArrows, scrollRef, rtl]);

  // MEH-1572: edge fades. The gradient itself lives in globals.css
  // (.chip-scroll-fade-mask); this component publishes only the two stop
  // depths. A side with nothing hidden past it publishes 0px, which collapses
  // that end of the mask to fully opaque — so a non-overflowing row shows no
  // fade at all, exactly as the MEH-1340 conditional divs did.
  const startPx = canScrollStart ? START_FADE_PX : 0;
  const endPx = canScrollEnd ? END_FADE_PX : 0;
  // The gradient runs `to left`, so its start stop is the physical RIGHT edge:
  // the row's start in Hebrew, its end on /en (as in SectionAnchorNav).
  /** @type {import("react").CSSProperties & Record<`--${string}`, string>} */
  const fadeVars = {
    "--chip-category-clearance": `${END_FADE_PX}px`,
    "--chip-fade-start": `${rtl ? startPx : endPx}px`,
    "--chip-fade-end": `${rtl ? endPx : startPx}px`,
  };

  return (
    <div className={`relative min-w-0 ${className}`}>
      {/* MEH-1383/MEH-1391: desktop-only edge scroll arrows. They sit
          OUTSIDE the masked scroller (siblings, not children), so the mask
          cannot fade the arrows themselves — the reason they stay here
          rather than moving inside. Per-direction visibility comes from the
          same hook signal that drives the mask. */}
      <ScrollArrows affordance={affordance} />
      <div
        ref={scrollRef}
        // MEH-1314: snap-proximity (NOT mandatory) so a chip rests aligned to
        // the edge at rest instead of clipped mid-way, while the partial peek
        // stays natural at the far edge and existing scrollIntoView is not
        // fought. snap-start / scroll-ps-* / scroll-pe-* are flow-relative —
        // RTL-safe.
        // MEH-1572: ps-0 / scroll-ps-0 — the shared inline-start inset (0),
        // so the first chip is flush with the section container edge and
        // lines up with the heading above it. Stated explicitly rather than
        // omitted so the value is greppable and deliberate.
        // MEH-1340: scroll-pe-12 matches the end fade width so scrollIntoView
        // on an active chip stops clear of the fade zone (no JS offset math).
        // MEH-3911: snap-proximity can re-snap a chip past the END edge back
        // under the fade, so that case scrolls to "start" (chipPastEndEdge).
        className="relative flex gap-2 overflow-x-auto py-[3px] scrollbar-hide min-w-0 ps-0 snap-x snap-proximity scroll-ps-0 scroll-pe-12 chip-scroll-fade-mask"
        // MEH-1572: the two mask stop depths (the gradient is in globals.css).
        style={fadeVars}
        // MEH-1465: category is now MULTI-select (a toolbar of toggle buttons),
        // not a single-choice radiogroup — both variants use role="toolbar";
        // aria-pressed on each button carries the on/off state.
        role="toolbar"
        aria-label={ariaLabel ?? (variant === "category" ? t("category_aria") : t("attribute_aria"))}
        // MEH-2199 chunk 1: the keyboard the role above has always declared.
        onKeyDown={onToolbarKeyDown}
      >
        {leading}
        {chips.map(withChipCopy).map((chip) => {
          const active = isActive(chip);
          // Sapir 22/12/2026: one selected look, the brand green, for «כל»,
          // for a category and for a service. It was dark green here, the
          // category's own colour there. docs/DESIGN.md «Discovery chips».
          const isCategorySelected = variant === "category" && chip.key !== "all" && active;
          return (
            <Pressable
              key={chip.key}
              ref={(el) => {
                if (el) chipRefs.current.set(chip.key, el);
                else chipRefs.current.delete(chip.key);
              }}
              type="button"
              data-roving-chip=""
              data-replay-tap="" // a tap before React runs is kept (MEH-4467)
              onClick={() => onChipClick(chip.key)}
              aria-pressed={active}
              // MEH-2199 chunk 1: roving tabindex — the row is ONE tab stop.
              tabIndex={chip.key === tabStopKey ? 0 : -1}
              className={`${DISCOVERY_CHIP} shrink-0 snap-start ${variant === "category" ? "max-w-[calc(100vw-2rem-var(--chip-category-clearance))]" : ""} ${active ? DISCOVERY_CHIP_SELECTED : DISCOVERY_CHIP_IDLE}`}
            >
              {/* MEH-2500: a SELECTED category chip swaps its glyph for a ✓:
                  colour can't be the only cue (WCAG 1.4.1). */}
              {isCategorySelected ? (
                <span className="shrink-0" aria-hidden="true">
                  <Check size={16} weight="bold" />
                </span>
              ) : (
                chip.icon && (
                  <span
                    className={!active && chip.iconColor ? "shrink-0 cat-ink" : "shrink-0"}
                    aria-hidden="true"
                    style={!active && chip.iconColor ? catInk(chip.iconColor) : undefined}
                  >
                    {chip.icon}
                  </span>
                )
              )}
              {variant === "category" ? (
                // Keep the full label in the accessibility tree. An unusually
                // long name may ellipsize, but never makes a chip wider than
                // the screen's usable width (page gutter + the 48px end fade).
                // The cap is in vw, not %: on a phone the row is content-sized
                // (shrink-0 inside the rail), so a % cap resolved against the
                // chips themselves and cut «כל הקטגוריות» to «כל …».
                <span className="min-w-0 truncate" title={chip.label}>{chip.label}</span>
              ) : chip.label}
            </Pressable>
          );
        })}
        {/* RTL scroll-end spacer: padding-inline-end is excluded from scrollWidth,
            so a real flex child is the only reliable way to reserve this space.
            MEH-1340: widened w-8 → w-12 to match the end fade, so at max scroll
            the last real chip clears the fade instead of sitting 16px under it.
            MEH-1572: conditional — a row whose chips all fit reserves nothing,
            which is the 48px of trailing dead space this ticket removes. */}
        {trailing}
        {hasOverflow && <div className="shrink-0 w-12" aria-hidden="true" />}
      </div>
    </div>
  );
}
