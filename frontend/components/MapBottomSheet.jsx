// @ts-check
"use client";

import { PHONE_SHEET_STILL } from "@/components/ui/phone-sheet";
import BusinessListBar from "@/components/BusinessListBar";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSlowLoading } from "@/lib/slow-loading";
import { addDragSample, flickDirection, releaseVelocity } from "@/lib/drag-release";
import { useTranslations } from "next-intl";
import { ArrowLeft } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";

import { SkeletonBlock } from "@/components/Skeleton";
import Button from "@/components/ui/Button";
import { surfaceLook } from "@/components/ui/surface-look";
import InlineMessage from "@/components/ui/InlineMessage";
import Notice from "@/components/ui/Notice";
import { useCityLabel } from "@/lib/place-names-context";

// S5 FINAL (MEH-763): split-view sheet — TWO snap points, peek + 45vh open.
// PEEK/HALF export names kept (useFirstVisitHints and useMapSync import PEEK —
// a marker tap leaves the sheet collapsed since MEH-3119; MapClient imports
// both) — only HALF's value moved 55→45.
// FULL (92vh) was dropped as a snap stop and, unused, removed (MEH-3161).
const PEEK = 14;
const HALF = 45;
const SNAPS = [PEEK, HALF];

// MEH-2510: PEEK is 14vh, but the nav pill floating over the sheet is a FIXED
// px band (`--bottom-nav-clearance`, BottomNav.jsx: viewport bottom → pill top,
// 72px on a phone with no safe area). On a short phone 14vh is smaller than
// that band plus the peek header, so the one line PEEK exists to show — the
// «N בתי עסק» count — sat under the pill: fully hidden at 375×667 (14vh = 93px),
// 8 of its 20px at 375×760. The floor is the band plus 3.5rem = drag handle
// (21px) + the count row (20px) + ~15px air. Phones tall enough that 14vh
// already clears it (≈ 915px and up) keep 14vh unchanged. The snap and drag
// math stays in vh on purpose: on a floored phone the first few vh of an upward
// drag from PEEK move nothing (~5vh = 33px at 667) — accepted over reworking
// the MEH-2148 gesture arbitration, which keys on `snap === PEEK`.
// Same fallback as the paddingBottom below, so both read one clearance.
const PEEK_FLOOR = "calc(var(--bottom-nav-clearance, calc(4.5rem + env(safe-area-inset-bottom, 0px))) + 3.5rem)";
// Every height the sheet renders or publishes goes through this, so the
// controls riding `--map-sheet-h` (NearMePill, MapPane, the attribution) follow
// the real edge, not the unfloored vh.
const sheetHeight = (vh) => `max(${vh}vh, ${PEEK_FLOOR})`;

/**
 * MEH-4467: where the sheet rests after a drag. A quick flick goes the way it
 * was flicked even when it was short; a slow drag goes to the nearer height.
 * @param {number} heightVh the height under the finger
 * @param {number} dy total movement in px, positive = downwards
 * @param {number} velocity px per ms at release, positive = downwards
 */
export function restingSnap(heightVh, dy, velocity) {
  const flick = flickDirection(dy, velocity);
  if (flick > 0) return PEEK;
  if (flick < 0) return HALF;
  return closest(heightVh);
}

function closest(value) {
  return SNAPS.reduce((a, b) => (Math.abs(b - value) < Math.abs(a - value) ? b : a));
}

// MEH-1054 (MAP-16): static list-row geometry shown while the feed's first
// fetch is in flight. Row height ≈ MobileSheetCard so the
// swap to real cards doesn't jump the sheet content.
function SheetListSkeleton({ label }) {
  const ref = useSlowLoading(); // MEH-4316
  return (
    // role="status" + existing common.skeleton.loading_businesses label —
    // mirrors SkeletonProducerGrid so AT hears "loading", not silence
    // (bars themselves stay aria-hidden).
    <div ref={ref} data-testid="sheet-list-skeleton" role="status" aria-label={label}>
      {[0, 1, 2, 3].map((i) => (
        <SkeletonBlock as="div" key={i} className="rounded-lg h-20 mb-3" aria-hidden="true" />
      ))}
    </div>
  );
}

// MEH-2148: gesture arbitration, extracted as a PURE function so the decision
// can be unit-tested without a touch device. Before this existed the drag
// listeners sat on the whole sheet with no arbitration at all, so every
// touchmove inside the list ALSO dragged the sheet height: a finger swiping
// down to read further collapsed the sheet to PEEK instead of scrolling.
//
// `dy` keeps the existing sign convention from the drag maths below
// (`startY - clientY`), so POSITIVE means the finger moved UP.
//
// The three claims, in the order they are checked:
//   1. the gesture did not start in the scroller (handle, header, count row)
//      -> the sheet always drags; there is nothing else those areas could do.
//   2. started in the scroller, sheet is at PEEK, finger up -> expand. At PEEK
//      the list is a few pixels tall and expanding is the only useful reading
//      of an upward swipe.
//   3. started in the scroller, list already at the top, finger down -> collapse.
//      This is the rubber-band position: there is no more content above, so the
//      sheet takes the gesture.
// Anything else belongs to the list, and the sheet must not call
// preventDefault() on it — that is what makes native scrolling work again.
export function sheetClaimsGesture({ startedInScroller, scrollTopAtStart, dy, snap }) {
  if (!startedInScroller) return true;
  if (snap === PEEK && dy > 0) return true;
  if (scrollTopAtStart === 0 && dy < 0) return true;
  return false;
}

// Direction is only meaningful once the finger has actually committed to one.
// Deciding on the first touchmove would read the 1-2px of jitter that starts
// every gesture and claim (or release) the sheet essentially at random.
const GESTURE_SLOP_PX = 4;

export default function MapBottomSheet({
  listHref = "/producers",
  sort = null,
  snap,
  onSnapChange,
  children,
  count,
  loading = false,
  filtered = false,
  onResetFilters,
  // MEH-2639: the city the visitor asked about, when that city returned
  // nothing AND no other filter is on. Truthy = the peek row explains the
  // city instead of counting, and offers NO "clear the filter" — clearing is
  // un-asking the question she just asked.
  zeroCity = "",
  // MEH-2639: near-me found nothing within 25km. A persistent notice above
  // the list, replacing a toast that vanished before it was read.
  nearMeEmpty = false,
  // MEH-2639: the count line names an area only when one is actually set.
  hasOrigin = false,
  // MEH-3119: px the picked-business card adds above the sheet's top edge.
  rideExtraPx = 0,
  // MEH-3198: the list failed to load. The peek row is the only line a phone
  // shows, so the failure and the retry live on it — not «אין בתי עסק».
  loadError = false,
  onRetry,
}) {
  const t = useTranslations("map.bottom_sheet");
  const tRoot = useTranslations();
  // MEH-1054: existing key reused for the skeleton's AT label (no new copy).
  const tSkeleton = useTranslations("common.skeleton");
  // MEH-2827 PR 4: a town with no businesses is a town someone could recommend.
  const tNav = useTranslations("nav.footer");
  const cityLabel = useCityLabel();
  const sheetRef = useRef(null);
  // MEH-2148: the scroller, so a touch can be attributed to the list or to the
  // sheet chrome. `sheetRef` cannot answer that — it contains both.
  const contentRef = useRef(null);
  const startY = useRef(0);
  const startSnap = useRef(snap);
  const dragging = useRef(false);
  // MEH-2148: per-touch arbitration state. `claimed` is deliberately tri-state:
  // undefined = not yet past the slop, true/false = decided ONCE for this touch
  // and never revisited, so a gesture cannot change owner mid-swipe.
  const startedInScroller = useRef(false);
  const scrollTopAtStart = useRef(0);
  const claimed = useRef(undefined);
  // MEH-4467: the finger's last positions, to tell a flick from a slow drag.
  const samples = useRef([]);
  const [transient, setTransient] = useState(null);

  const heightVh = transient ?? snap;

  // MEH-970 R2: publish the sheet's live visible height as the `--map-sheet-h`
  // CSS var on <html> — the `--cookie-banner-h` precedent (MEH-850). Map
  // controls that must ride the sheet edge (the NearMePill) self-position via
  // calc(var(--map-sheet-h) + gap) instead of guessing a fixed offset. `heightVh`
  // is `transient ?? snap`, so this updates on every drag frame AND every snap —
  // the pill tracks the edge continuously through both. Published as the same
  // `sheetHeight()` string the sheet's own `height` uses (MEH-2510 floor).
  // The value is an opaque CSS length — `max(<n>vh, calc(...))` — never a number:
  // consumers must only drop it into calc()/max(), never parse it (MEH-2532).
  //
  // `--map-sheet-anim` publishes the sheet's OWN transition mode (this same
  // `transient != null ? "none" : 0.3s` split the sheet uses on its height, line
  // ~110) so the pill animates its `bottom` in LOCKSTEP: 0ms during a drag →
  // instant finger-tracking, 300ms on a snap → the pill glides with the sheet
  // instead of teleporting to the target while the sheet is still animating (that
  // teleport briefly floated the pill over the collapsing cards on a button/marker
  // HALF→PEEK collapse — the very overlap class this ticket fixes).
  //
  // MEH-3119: `--map-sheet-own-h` is the sheet alone; `--map-sheet-h` is the
  // edge the map controls ride. They differ only while the picked-business
  // card floats on top of the sheet (`rideExtraPx` = its height + gap), so the
  // controls and the attribution clear the card with no change of their own.
  useEffect(() => {
    const root = document.documentElement;
    const own = sheetHeight(heightVh);
    root.style.setProperty("--map-sheet-own-h", own);
    root.style.setProperty("--map-sheet-h", rideExtraPx > 0 ? `calc(${own} + ${rideExtraPx}px)` : own);
    root.style.setProperty("--map-sheet-anim", transient != null ? "0ms" : "300ms");
  }, [heightVh, transient, rideExtraPx]);
  // Clean up ONLY on unmount so a non-/map page never inherits a stale offset
  // (mirrors CookieBanner.jsx:50). Kept separate from the publish effect so the
  // per-frame drag updates don't churn a remove/re-add cycle.
  useEffect(() => {
    return () => {
      const root = document.documentElement;
      root.style.removeProperty("--map-sheet-h");
      root.style.removeProperty("--map-sheet-own-h");
      root.style.removeProperty("--map-sheet-anim");
    };
  }, []);

  const onTouchStart = useCallback((e) => {
    startY.current = e.touches[0].clientY;
    startSnap.current = snap;
    dragging.current = true;
    samples.current = [{ y: startY.current, t: e.timeStamp }];
    // MEH-2148: sampled at touchstart, not at touchmove. By the time the finger
    // has moved, `scrollTop` may already have changed under a native scroll,
    // and "was the list at the top when this gesture began" is the question
    // the arbiter actually needs answered.
    const scroller = contentRef.current;
    startedInScroller.current = Boolean(scroller && scroller.contains(e.target));
    scrollTopAtStart.current = scroller ? scroller.scrollTop : 0;
    claimed.current = undefined;
  }, [snap]);

  const onTouchMove = useCallback((e) => {
    if (!dragging.current) return;
    const dy = startY.current - e.touches[0].clientY;
    samples.current = addDragSample(samples.current, { y: e.touches[0].clientY, t: e.timeStamp });

    // MEH-2148: decide once, past the slop, then stop asking.
    if (claimed.current === undefined) {
      if (Math.abs(dy) < GESTURE_SLOP_PX) return;
      claimed.current = sheetClaimsGesture({
        startedInScroller: startedInScroller.current,
        scrollTopAtStart: scrollTopAtStart.current,
        dy,
        // startSnap, not the live `snap` prop: the snap this gesture BEGAN at
        // is what the user aimed from, and `snap` can change mid-drag.
        snap: startSnap.current,
      });
      if (!claimed.current) {
        // The list owns this touch. Do nothing at all — no preventDefault, no
        // transient height — and stand down for the rest of it, so the native
        // scroll runs exactly as if this component had no listeners.
        dragging.current = false;
        return;
      }
    }

    // Claimed: suppress the native scroll/rubber-band for this gesture. The
    // listener is registered non-passive precisely so this call is honoured;
    // under the previous `{ passive: true }` it would have been a console
    // warning and a no-op. `cancelable` is checked because a browser that has
    // already committed to scrolling reports the event as non-cancelable.
    if (e.cancelable) e.preventDefault();
    const dvh = (dy / window.innerHeight) * 100;
    const next = Math.max(PEEK, Math.min(HALF, startSnap.current + dvh));
    setTransient(next);
  }, []);

  const onTouchEnd = useCallback((e) => {
    const wasClaimed = claimed.current === true;
    claimed.current = undefined;
    if (!dragging.current) return;
    dragging.current = false;
    // MEH-2148: snap only for a gesture the sheet actually took. Without this,
    // a plain list scroll would still land in closest() and re-snap the sheet
    // on every finger lift -- the same bug one layer down.
    if (!wasClaimed) return;
    const dy = e.changedTouches[0].clientY - startY.current;
    const snapped = restingSnap(transient ?? snap, dy, releaseVelocity(samples.current, e.timeStamp));
    setTransient(null);
    onSnapChange(snapped);
  }, [transient, snap, onSnapChange]);

  // A call or a system gesture took the touch: back to where it rested.
  const onTouchCancel = useCallback(() => {
    claimed.current = undefined;
    dragging.current = false;
    setTransient(null);
  }, []);

  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    // MEH-2148: NON-passive. preventDefault() inside a passive listener is
    // ignored by the browser, so the arbitration above would decide correctly
    // and then fail to act on it.
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchCancel);
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchCancel);
    };
  }, [onTouchStart, onTouchMove, onTouchEnd, onTouchCancel]);

  return (
    <div
      ref={sheetRef}
      data-testid="map-bottom-sheet"
      // .vv-pin-exempt: the map controls ride this sheet's edge via --map-sheet-h and would split from it (globals.css .vv-pin note)
      className={`vv-pin-exempt fixed inset-x-0 bottom-0 z-map-sheet flex flex-col ${PHONE_SHEET_STILL}`}
      style={{
        height: sheetHeight(heightVh),
        transition: transient != null ? "none" : "height 0.3s cubic-bezier(0.32,0.72,0,1)",
        // MEH-2148: was a flat 64-pixel literal -- a static twin of a nav band
        // that has not been that tall since the pill redesign. The live
        // clearance is 72-106px, so the last rows of the list sat UNDER the
        // pill -- measured with the sheet open and scrolled to the end, the last
        // row's bottom edge landed exactly on the pill's top. Unlike the other
        // consumers in this PR this is not a parity swap: it is +16px at the
        // fallback, and that difference is the bug being fixed.
        paddingBottom: "calc(var(--bottom-nav-clearance, calc(4.5rem + env(safe-area-inset-bottom, 0px))) + 8px)",
      }}
    >
      {/* Drag handle — MEH-1029 (MAP-11): S5 chrome 44×5 (was 32×4). Warm tan
          (#D4C5A9) kept as-is — tokenization is a separate token-additions issue.
          `justify-center` is the direction-neutral centering idiom (no physical prop). */}
      {/* MEH-3119: a click on the handle toggles the sheet. A marker tap used to
          be the only non-touch way to open it; it now leaves the sheet at
          PEEK, so without this a mouse (narrow window, tablet with a pointer)
          could not open the list at all. A touch DRAG does not end in a
          click (a moved finger is not a tap), so the two do not fight. */}
      <div
        className="flex justify-center py-2 cursor-grab shrink-0"
        aria-hidden="true"
        data-testid="map-sheet-handle"
        onClick={() => onSnapChange(snap === PEEK ? HALF : PEEK)}
      >
        <div className={`${surfaceLook("sand", "round", "none")} w-11 h-[5px]`} />
      </div>

      {/* Peek header */}
      <div className="px-4 pb-2 shrink-0 flex items-center justify-between">
        {/* MEH-935: ICU plural — count=1 singular, count=2 Hebrew dual, ≥3 plural.
            Was `{count} {t("title")}` (static noun → "1 בתי עסק מקומיים באזור").
            MEH-1029 (MAP-11): gold accent token (styling only; count string unchanged). */}
        {loading ? (
          // MEH-1054: while loading, a short pulse bar holds the count's slot —
          // rendering "0 בתי עסק" before the first response would read as a
          // (false) empty result. Count string itself unchanged (MAP-16
          // constraint: geometry only, no copy change).
          <BusinessListBar listHref={listHref} sort={sort} className="w-full max-md:-my-2">
            <SkeletonBlock
              data-testid="sheet-count-skeleton"
              className="rounded-lg inline-block"
              style={{ width: "120px", height: "14px" }}
              aria-hidden="true"
            />
          </BusinessListBar>
        ) : loadError && count === 0 && onRetry ? (
          <div className="flex items-center justify-between gap-3 w-full">
            <InlineMessage className="font-medium" data-testid="sheet-load-error">
              {tRoot("map.errors.load_failed")}
            </InlineMessage>
            <Button variant="text" size="sm" onClick={onRetry} data-testid="sheet-retry" className="-my-2.5 shrink-0">
              {tRoot("error.retry")}
            </Button>
          </div>
        ) : zeroCity ? (
          // MEH-2639: a town with no businesses is not an empty result. The
          // list below is the full set, nearest-first from this town's
          // centroid, so the row says what happened and what follows.
          <div className="flex flex-wrap items-center justify-between gap-x-3 w-full">
            <p className="text-sm font-medium text-text" data-testid="sheet-city-zero">
              {t("city_zero", { city: cityLabel(zeroCity) })}
            </p>
            <Link
              href={`/recommend?city=${encodeURIComponent(zeroCity)}`}
              data-testid="recommend-link-city-zero"
              className="-my-2.5 shrink-0 inline-flex items-center gap-1 min-h-touch text-sm font-semibold text-primary hover:text-primary-dark rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {tNav("recommend")}
              <ArrowLeft size={16} className="ltr:rotate-180" aria-hidden="true" />
            </Link>
          </div>
        ) : count === 0 && filtered && onResetFilters ? (
          // MEH-2425: zero BECAUSE of filters is not an empty area. "אין בתי
          // עסק מקומיים באזור" under five active filters read as "nothing
          // here" (Sapir 27/10); the peek row is the only line a phone shows,
          // so the cause and the way out both live on it.
          <div className="flex items-center justify-between gap-3 w-full">
            <p className="text-sm font-medium text-text" data-testid="sheet-filtered-zero">
              {t("count_filtered_zero")}
            </p>
            {/* Filled, as the way out on the other empty screens; raised a little, off the bottom bar. */}
            <Button type="button" size="sm" onClick={onResetFilters} data-testid="sheet-reset-filters" className="-mt-4 -mb-1 shrink-0">
              {tRoot("producers.title.all")}
            </Button>
          </div>
        ) : (
          <BusinessListBar listHref={listHref} sort={sort} className="w-full max-md:-my-2">
            <p className="text-sm font-medium text-text numeric" data-testid="sheet-count">
              {/* MEH-2639: "באזור" is a claim about a place. Without an origin
                  or a city there is no place it refers to, and the map is
                  showing the whole country. */}
              {hasOrigin ? t("count_area", { count }) : t("count", { count })}
            </p>
          </BusinessListBar>
        )}
      </div>

      {/* Scrollable content — MEH-1133: `pt-1` gives the first card a little
          breathing room under the peek header (the header's `pb-2` alone left the
          first card's top edge visually touching the count row). Small so it
          doesn't eat the already-short PEEK content area.
          MEH-1298: `[overflow-anchor:none]` was set for the pinned selected
          card's mount -> scrollTop compensation. MEH-3119 moved that card out
          of the sheet (it floats over the map), so nothing mounts above the
          list any more; the class stays so a list that re-sorts under a
          finger does not get the browser's own anchoring shift. */}
      {/* MEH-2148: `[overscroll-behavior-y:contain]` stops a scroll that reaches
          either end of this list from chaining to the document underneath —
          the effect visible in the 21/08 captures as the page itself moving
          behind the sheet (RTL scrollbar, clipped chip row). `contain` and not
          `none`: it blocks the chaining, keeps the local rubber-band. */}
      <div
        ref={contentRef}
        data-testid="map-sheet-content"
        data-own-scroll=""
        // MEH-4467: at PEEK the list has no visible height, so Tab moved
        // through businesses nobody could see. Keyboard focus opens the sheet.
        onFocus={(e) => {
          if (snap === PEEK && e.target.matches(":focus-visible")) onSnapChange(HALF);
        }}
        // MEH-4467: scroll-p*: the picked row stops with its whole frame in sight,
        // not flush with the edge, where its border was cut; pb-4: the last row too.
        // An empty list has nothing to focus, and a scroll area a keyboard
        // cannot reach is an axe failure (scrollable-region-focusable).
        tabIndex={!loading && count === 0 ? 0 : undefined}
        className="flex-1 overflow-y-auto overscroll-y-contain [overflow-anchor:none] px-4 pt-1 pb-4 scroll-pt-2 scroll-pb-4"
      >
        {/* MEH-2639: the near-me notice. Above the list, inside the scroller,
            so it travels with the results it explains rather than stealing a
            line of the peek row — which on a phone is the only line visible
            before the visitor drags the sheet up. */}
        {!loading && nearMeEmpty && (
          <Notice data-testid="sheet-near-me-empty" className="mb-3">{t("near_me_empty")}</Notice>
        )}
        {loading ? <SheetListSkeleton label={tSkeleton("loading_businesses")} /> : children}
      </div>
    </div>
  );
}

export { PEEK, HALF };
