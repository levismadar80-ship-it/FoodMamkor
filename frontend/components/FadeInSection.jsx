// @ts-check
"use client";

import { forwardRef, useCallback, useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { useRevealSkip } from "@/lib/route-memory";

/**
 * The "fade + slide up" entry animation used across the site. Per docs/archive/UX_FIXES.md Fix 6, this is the
 * ONLY motion primitive we use — no 3D rotations, no bounce easing,
 * no heavy perspective. Just fade + slide.
 *
 * MEH-3987: the pose is two CSS classes (`.reveal` / `.reveal-shown` in
 * app/globals.css) and a transition between them. It was a `motion.*` element with `initial` until pages
 * were kept alive on Back: framer puts an element back in its `initial` pose
 * every time its effects run again (VisualElement.mount, "reset motion
 * values to their initial state"), and a kept page runs its effects again
 * each time it is shown, so every block went to opacity 0 and slid in again
 * on Back. No prop can switch that off after the first render. A class that
 * is already on the element when the page is shown has nothing to replay.
 * The trigger is framer-motion's own `useInView` hook (`once`), which keeps
 * its answer as React state and so survives a hide and a show.
 * Checked first (Sapir 30/11): motion 14.9 added `keepValuesOnRemount` on
 * its PresenceContext for this case, but it is undocumented, its changelog
 * calls undocumented APIs internal, and it needs the 13 → 14 major upgrade.
 *
 * Reduced-motion: the CSS draws the block in place, no fade and no slide.
 *
 * MEH-4135 — fails visible. The hiding rules apply only under
 * `html[data-reveal]` (lib/reveal-gate-inline.js), so without JS, without
 * IntersectionObserver, or when the app never hydrates, every block is drawn
 * where it is. Here, one more net: if a block is on screen and still not
 * shown REVEAL_FAILSAFE_MS after its own delay + duration (an observer that
 * watches nothing, as in MEH-4129), it is shown without waiting for it, on
 * load and again after each scroll.
 *
 * Timing: the default (600ms / y=40) is the original editorial reveal,
 * still used by the home blocks. MEH-788 adds REVEAL_PRESET — a faster
 * (250ms / y=16) scroll-reveal in the 150–300ms spec band — for the
 * /about + ProducerDetail section reveals. Spread it: `<FadeInSection
 * {...REVEAL_PRESET}>`. Single source for the new timing — no per-call
 * magic numbers, and no motion token exists yet (MEH-136 ships none).
 *
 * Usage:
 *   <FadeInSection>        wraps any block (600ms editorial)
 *   <FadeInSection {...REVEAL_PRESET}>  250ms section scroll-reveal (MEH-788)
 *   <FadeInSection delay={0.1}>  staggered card
 *   <FadeInSection as="h1" immediate>  hero text that animates on mount
 *   <FadeInSection fade={false}>  slide only: the text is visible before JS runs
 *   <FadeInSection shown={railInView}>  a parent decides when (one trigger for a row)
 */

// MEH-788: gentle scroll-reveal preset — small translateY, 250ms (within the
// 150–300ms band), no spring. Opacity/transform only → no layout shift.
export const REVEAL_PRESET = { duration: 0.25, y: 16 };

const EASE = [0.25, 0.46, 0.45, 0.94];
/** MEH-4135: grace after delay + duration before an on-screen block is forced shown. */
export const REVEAL_FAILSAFE_MS = 1500;
const MS_PER_S = 1000;

/** @param {HTMLElement} node true when some of the node is inside the viewport. */
function isOnScreen(node) {
  const rect = node.getBoundingClientRect();
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    rect.bottom > 0 &&
    rect.top < globalThis.innerHeight
  );
}

/**
 * One window scroll listener for every block that is still waiting to be
 * shown (the home grid wraps each card in one, so N cards used to be N
 * listeners and N debounce timers per scroll tick). It is added when the first
 * block subscribes and removed when the last one leaves. Subscribers are
 * grouped by their wait, and each group has ONE debounce timer, so a block's
 * check still runs `waitMs` after the scroll stops, as before.
 * @type {Map<number, { checks: Set<() => void>, id: ReturnType<typeof setTimeout> | undefined }>}
 */
const scrollGroups = new Map();
/** @type {Set<() => void>} */
const scrollListeners = new Set();
const onSharedScroll = () => {
  for (const [waitMs, group] of scrollGroups) {
    clearTimeout(group.id);
    group.id = setTimeout(() => {
      for (const check of [...group.checks]) check();
    }, waitMs);
  }
  for (const onScrolled of scrollListeners) onScrolled();
};
/**
 * @param {number} waitMs
 * @param {() => void} check run `waitMs` after scrolling stops
 * @param {() => void} onScrolled run on every scroll tick (cancels the mount check)
 * @returns {() => void} unsubscribe
 */
function subscribeScroll(waitMs, check, onScrolled) {
  if (scrollListeners.size === 0) {
    globalThis.addEventListener("scroll", onSharedScroll, { passive: true });
  }
  scrollListeners.add(onScrolled);
  let group = scrollGroups.get(waitMs);
  if (!group) {
    group = { checks: new Set(), id: undefined };
    scrollGroups.set(waitMs, group);
  }
  group.checks.add(check);
  const joined = group;
  return () => {
    joined.checks.delete(check);
    if (joined.checks.size === 0) {
      clearTimeout(joined.id);
      if (scrollGroups.get(waitMs) === joined) scrollGroups.delete(waitMs);
    }
    scrollListeners.delete(onScrolled);
    if (scrollListeners.size === 0) {
      globalThis.removeEventListener("scroll", onSharedScroll);
    }
  };
}

/**
 * MEH-4135: returns true once a block that is on screen (or was never
 * attached) has waited `waitMs` without being shown. Checked after mount and
 * again `waitMs` after each scroll stops, so a block whose observer is dead is
 * shown when it is scrolled to as well; a working observer has shown it by
 * then. Stops listening once the block is shown. The app-hydrated flag for the
 * head gate is components/RevealReady.jsx, which every page has. The scroll
 * listener is shared (subscribeScroll above).
 * @param {{ current: HTMLElement | null }} ref
 * @param {number} waitMs
 * @param {boolean} shown
 */
function useRevealFailsafe(ref, waitMs, shown) {
  const [forced, setForced] = useState(false);
  useEffect(() => {
    if (shown) return undefined;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let id;
    const check = () => {
      const node = ref.current;
      if (!node || isOnScreen(node)) setForced(true);
    };
    // A scroll cancels this block's own mount check; the shared group timer
    // runs `check` waitMs after the scroll stops.
    const onScrolled = () => clearTimeout(id);
    id = setTimeout(check, waitMs);
    const unsubscribe = subscribeScroll(waitMs, check, onScrolled);
    return () => {
      clearTimeout(id);
      unsubscribe();
    };
  }, [ref, waitMs, shown]);
  return forced;
}
/** Handed to `useInView` when this block does not watch the viewport itself. */
const NOT_OBSERVED = { current: null };

/**
 * Any other prop (id, role, aria-*, data-*, ref) goes to the element.
 * @param {{
 *   children?: import("react").ReactNode,
 *   as?: keyof import("react").JSX.IntrinsicElements,
 *   delay?: number,
 *   duration?: number,
 *   y?: number,
 *   immediate?: boolean,
 *   fade?: boolean,
 *   amount?: number,
 *   ease?: number[],
 *   shown?: boolean,
 *   className?: string,
 *   style?: import("react").CSSProperties,
 * } & import("react").HTMLAttributes<HTMLElement> & { ref?: unknown, [data: `data-${string}`]: unknown }} props
 *   delay / duration in seconds; y = px the block rises; immediate = reveal
 *   as soon as any of the block is on screen (hero text); fade false = slide
 *   only; amount = share of the block in view that triggers it; ease =
 *   cubic-bezier control points; shown = set by a parent that owns the trigger.
 * @param {import("react").ForwardedRef<HTMLElement>} callerRef
 *   MEH-4129: a ref from the caller, merged with the one useInView watches.
 */
function FadeInSection({
  children,
  as: Component = "div",
  delay = 0,
  duration = 0.6,
  y = 40,
  immediate = false,
  fade = true,
  amount = 0.2,
  ease = EASE,
  shown: shownByParent,
  className = "",
  style,
  ...rest
}, callerRef) {
  const ref = useRef(null);
  // MEH-4129: under React 19 `ref` is a plain prop, so a caller's ref left in
  // `rest` replaced this one and useInView watched nothing: the block stayed
  // at opacity 0 (the business page «אודות», v1.5.28). Both refs get the node.
  const setRef = useCallback(
    (/** @type {HTMLElement | null} */ node) => {
      ref.current = node;
      if (typeof callerRef === "function") callerRef(node);
      else if (callerRef && typeof callerRef === "object") /** @type {any} */ (callerRef).current = node;
    },
    [callerRef],
  );
  // MEH-2714: the reveal belongs to the first visit. Coming back to a route
  // (browser back from a business page) renders the block in place — no fade.
  const skipReveal = useRevealSkip();
  const watchesViewport = shownByParent === undefined;
  // `immediate` (hero text) reveals as soon as any of it is on screen, which
  // for a block above the fold is the first frame after mount. The same hook
  // answers both cases, so no "mounted" state is set from an effect.
  const inView = useInView(watchesViewport ? ref : NOT_OBSERVED, {
    once: true,
    amount: immediate ? "some" : amount,
  });

  const triggered = skipReveal || (shownByParent ?? inView);
  // A block on screen whose trigger never came (its own observer, or a
  // parent's `shown`) is shown anyway: the content wins over the row's timing.
  const forced = useRevealFailsafe(
    ref,
    (delay + duration) * MS_PER_S + REVEAL_FAILSAFE_MS,
    triggered,
  );
  const shown = triggered || forced;
  const Tag = /** @type {any} */ (Component);
  return (
    <Tag
      {...rest}
      ref={setRef}
      className={`reveal${fade ? " reveal-fade" : ""}${shown ? " reveal-shown" : ""} ${className}`.trim()}
      style={{
        "--reveal-y": `${y}px`,
        "--reveal-duration": `${duration}s`,
        "--reveal-delay": `${delay}s`,
        "--reveal-ease": `cubic-bezier(${ease.join(", ")})`,
        ...style,
      }}
    >
      {children}
    </Tag>
  );
}

export default forwardRef(FadeInSection);
