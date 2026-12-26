// @ts-check
"use client";

import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { X } from "@phosphor-icons/react";
import { boundaryRect, clamp } from "@/lib/panel-position";
import { tabStops } from "@/lib/tab-stops";
import useBackCloses from "@/lib/use-back-closes";

/**
 * Module:   Popover
 * Purpose:  Click/tap-opened rich-content popover primitive — the "press for
 *           more" sibling of ui/Tooltip (which stays hover/focus + string-only).
 *           Built per the MEH-800 locked API plan to absorb BadgeRow's inline
 *           click-popover without redesigning Tooltip. MEH-1334 chunk 3 adds an
 *           OPT-IN mobile bottom-sheet presentation (`sheetOnMobile`) with a
 *           focus trap + backdrop, per the approved a11y spec (revision-2 #10).
 *           MEH-1592 adds a second OPT-IN presentation (`overlay`) — a
 *           body-portalled, viewport-positioned panel that clears a caller-
 *           supplied boundary element instead of opening into the flow.
 * Does NOT: hover-open, portal/float on desktop BY DEFAULT (without `overlay`
 *           it positions absolutely inside its own wrapper, exactly like the
 *           BadgeRow popover it replaces), or trap focus in the default
 *           anchored mode (content is reachable, not a modal). Consumers that
 *           pass neither sheetOnMobile nor overlay are byte-identical to
 *           pre-1334.
 * Related:  components/ui/Tooltip.jsx (hover primitive, untouched) ·
 *           components/BadgeRow.jsx (first consumer; hero seal opts into the
 *           sheet) · components/ProducerCard.jsx (the +N overflow chip; the
 *           only `overlay` consumer) · __tests__/Popover.test.jsx
 * History:  MEH-800 (creation — MEH-792 deferred half / tooltip-unify ch. 2);
 *           MEH-1334 chunk 3 (mobile bottom-sheet + focus trap);
 *           MEH-1547 (ProducerCard +N becomes a Popover trigger);
 *           MEH-1592 (overlay mode — the +N panel collided with sibling
 *           badge pills + the card title, see below);
 *           MEH-1871 (overlay dismisses on scroll/resize instead of
 *           repositioning — the clamped reposition pinned the panel to the
 *           viewport once its anchor scrolled away).
 *           MEH-2622 (the mobile sheet is portalled to <body> too, and is
 *           not selectable — on iOS it opened inside a pressed card and a
 *           long press tinted the page in the selection colour).
 */

// MEH-1592: overlay-mode geometry. GAP = distance between the panel and the
// boundary it clears; PAD = minimum distance from any viewport edge (the
// "shift" budget of the flip/shift pair).
const OVERLAY_GAP = 8;
const OVERLAY_PAD = 8;

// MEH-2230: `clamp` now lives in lib/panel-position.js so AdminRowMenu reuses
// this exact geometry instead of growing a second copy (Smell #1). Behaviour is
// byte-identical — the definition moved, it did not change.

// ProducerCard IS server-rendered on /producers (page.jsx SSR-seeds page 1), so
// this component renders on the server — where useLayoutEffect logs a React
// warning on every card. The overlay measurement needs real layout and can only
// run in the browser, so the server gets the (never-invoked) useEffect instead.
const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

// Placement is logical (start-anchored) so it flips correctly in RTL.
const PLACEMENT_CLASSES = {
  // MEH-4467: `origin-*` is physical in CSS, so the start corner is named per
  // direction: the panel grows out of the trigger's side.
  bottom: "top-full mt-2 start-0 ltr:origin-top-left rtl:origin-top-right",
  top: "bottom-full mb-2 start-0 ltr:origin-bottom-left rtl:origin-bottom-right",
};

/**
 * @param {object} props
 * @param {import("react").ReactElement} props.trigger — a single native
 *   element (or forwardRef component); receives onClick toggle,
 *   aria-expanded, aria-haspopup="dialog" (dialog role or sheetOnMobile only),
 *   and an id (kept if it already has one).
 *   Its own onClick, if any, still runs first.
 * @param {import("react").ReactNode} props.children — rich content.
 * @param {"top"|"bottom"} [props.placement="bottom"]
 * @param {"tooltip"|"dialog"} [props.role="tooltip"] - per content kind.
 * @param {boolean} [props.sheetOnMobile=false] - below lg, present as a fixed
 *   bottom sheet with backdrop + focus trap (MEH-1334), portalled to
 *   document.body (MEH-2622). Desktop unchanged.
 * @param {string} [props.contentClassName] - width/extras on the ANCHORED
 *   panel only (widths like w-64 would fight the sheet's inset-x-0 stretch).
 * @param {string} [props.sheetContentClassName] - layout extras for the sheet
 *   presentation (no widths).
 * @param {string} [props.contentTestId] - data-testid passthrough.
 * @param {boolean} [props.overlay=false] - MEH-1592. Render the ANCHORED panel
 *   in an overlay layer (portal → document.body, `position: fixed`) positioned
 *   against the viewport instead of absolutely inside the wrapper. Use when the
 *   default in-flow panel would overlap siblings or be clipped by an ancestor's
 *   `overflow-hidden`. No effect in sheet mode (the sheet is already fixed).
 * @param {import("react").RefObject<HTMLElement>} [props.avoidRef] - overlay
 *   mode only. The panel is placed so it fully clears THIS element's box
 *   (above it, flipping below when there is no room). Defaults to the trigger,
 *   which only clears the trigger itself — pass the row/container when the
 *   siblings inside it must be cleared too.
 * @param {string} [props.closeLabel] - MEH-3271. Accessible name of the
 *   visible ✕ the mobile SHEET shows at its top end (WCAG 2.2 2.5.7: a
 *   non-drag, discoverable way out). No label → no ✕ (this primitive has no
 *   translations of its own; callers pass `common.aria.close`). The anchored
 *   and overlay panels never show it.
 */
export default function Popover({
  trigger,
  children,
  placement = "bottom",
  role = "tooltip",
  sheetOnMobile = false,
  contentClassName = "",
  sheetContentClassName = "",
  contentTestId,
  overlay = false,
  avoidRef = null,
  closeLabel = "",
}) {
  const [open, setOpen] = useState(false);
  // Sheet presentation is decided ONCE per open (matchMedia at tap time) so
  // the panel doesn't jump between modes on resize while open.
  const [sheetActive, setSheetActive] = useState(false);
  const wrapRef = useRef(null);
  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const backdropRef = useRef(null);
  const autoId = useId();
  const triggerId = trigger.props?.id ?? `${autoId}-trigger`;

  // MEH-1592 — overlay placement. `null` until measured so the panel never
  // paints at 0,0 for a frame before it is positioned (it renders hidden).
  const [pos, setPos] = useState(null);
  const overlayActive = open && overlay && !sheetActive;
  const sheetOpen = open && sheetActive;
  const portalled = overlayActive || sheetOpen;

  // MEH-4467: the boundary is read through boundaryRect(), so the compiler
  // sees the ref object as the dependency, which is what [avoidRef] says.
  const reposition = useCallback(() => {
    const triggerEl = triggerRef.current;
    const panelEl = panelRef.current;
    if (!triggerEl || !panelEl) return;

    const t = triggerEl.getBoundingClientRect();
    // The box the panel must clear. Defaults to the trigger; ProducerCard
    // passes the whole badge strip so WRAPPED siblings are cleared too —
    // clearing only the trigger leaves a second-line pill in the panel's path.
    const boundary = boundaryRect(avoidRef, t);
    const panelRect = panelEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // FLIP — prefer above the boundary (on a card the strip sits at the photo's
    // bottom edge, so "above" is open photo space and everything that could
    // collide is below). Fall back to below it when there is no room.
    let top = boundary.top - OVERLAY_GAP - panelRect.height;
    const above = top >= OVERLAY_PAD;
    if (!above) top = boundary.bottom + OVERLAY_GAP;
    top = clamp(OVERLAY_PAD, top, vh - panelRect.height - OVERLAY_PAD);

    // SHIFT — align the panel's inline-start edge to the trigger's, then clamp
    // into the viewport. Logical throughout: `inset-inline-start` measures from
    // the RIGHT edge under RTL, so the offset is derived per direction rather
    // than with a physical left/right (.claude/rules/rtl.md).
    //
    // Direction MUST be read from the PANEL, not the trigger: `insetInlineStart`
    // resolves against the panel's containing block, which after portalling is
    // <body> (dir="rtl"). The +N trigger carries its own dir="ltr" so the "+2"
    // numeral renders LTR (ProducerCard.jsx) — reading direction there returned
    // "ltr" and mirrored the panel to the far edge (measured 982px from its own
    // trigger at 1440px, while still passing the 0-intersection assertions).
    const rtl = getComputedStyle(panelEl).direction === "rtl";
    const rawStart = rtl ? vw - t.right : t.left;
    const start = clamp(
      OVERLAY_PAD,
      rawStart,
      vw - panelRect.width - OVERLAY_PAD,
    );

    // MEH-4467: the point it grows from — the trigger's middle, on the edge
    // that faces the trigger. transform-origin is physical, hence the flip.
    const panelLeft = rtl ? vw - start - panelRect.width : start;
    const originX = clamp(0, t.left + t.width / 2 - panelLeft, panelRect.width);

    setPos({ top, start, origin: `${originX}px ${above ? "100%" : "0%"}` });
  }, [avoidRef]);

  // Measure AFTER the panel is in the DOM but BEFORE paint.
  //
  // MEH-1871: the panel is measured ONCE per open and then DISMISSED on the
  // first scroll/resize/orientationchange — it is not re-positioned.
  //
  // This replaces a reposition-on-scroll loop that was here before. That loop
  // was not merely insufficient, it produced the reported bug: `reposition`
  // clamps `top` into the viewport (see the clamp above), so once the anchor
  // scrolled off-screen the panel stopped tracking it and PINNED at
  // OVERLAY_PAD — riding the viewport instead of leaving with its anchor
  // ("בא איתי למעלה", Sapir's 03/08 repro on the +N badge panel). Tracking it
  // properly needs an autoUpdate/ancestorScroll loop (Floating UI's model);
  // for a transient tap-disclosure the accepted pattern is dismissal, which is
  // also what keeps this primitive zero-dependency.
  useIsomorphicLayoutEffect(() => {
    if (!overlayActive) {
      setPos(null);
      return undefined;
    }
    reposition();
    const dismiss = () => setOpen(false);
    // The viewport position AT OPEN. A scroll dismisses only when the page has
    // actually MOVED since then — a scroll event whose position equals the
    // opening position means the panel opened during a scroll that had already
    // landed, and dismissing on it would close the panel the tap just opened.
    //
    // Measured 03/08 (MEH-1871): on a 375px viewport, tapping a badge pill that
    // sits below the fold scrolls it into view first; the resulting scroll EVENT
    // arrives ~150ms AFTER the panel opened, at the position the page had
    // already reached. The e2e spec `badge-tooltip-collision S1` caught this at
    // 375 while desktop (no scroll needed, 0 events) passed. The real-user form
    // is the same: tapping during iOS momentum scroll would open and instantly
    // close. This is a position comparison, not a debounce or a distance
    // threshold — the first real movement still closes immediately.
    const openX = window.scrollX;
    const openY = window.scrollY;
    const dismissOnScroll = () => {
      if (window.scrollX !== openX || window.scrollY !== openY) setOpen(false);
    };
    // Capture phase so a scrolling ANCESTOR counts too: scroll does not bubble
    // to window from a scrollable container, but it does reach window on the
    // way down. Passive — the handler never calls preventDefault.
    window.addEventListener("scroll", dismissOnScroll, { capture: true, passive: true });
    window.addEventListener("resize", dismiss);
    window.addEventListener("orientationchange", dismiss);
    return () => {
      window.removeEventListener("scroll", dismissOnScroll, { capture: true });
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("orientationchange", dismiss);
    };
  }, [overlayActive, reposition]);

  // Esc + outside-click dismissal — document mousedown + window keydown,
  // the exact contract BadgeRow's tests assert. Esc returns focus to the
  // trigger; outside-click deliberately does NOT steal focus back (the
  // user clicked elsewhere on purpose).
  useEffect(() => {
    if (!open) return undefined;
    const handleClick = (e) => {
      // MEH-1592: in overlay mode the panel is portalled to <body>, so it is no
      // longer a descendant of wrapRef — without the second check a click on
      // the disclosed content would read as "outside" and close the panel.
      if (wrapRef.current?.contains(e.target)) return;
      if (panelRef.current?.contains(e.target)) return;
      // MEH-2622: the sheet backdrop is portalled too. A mousedown on it must
      // not close the sheet here — that would unmount the backdrop before its
      // click lands, and the click would fall through onto whatever card sits
      // underneath. The backdrop closes via its own onClick.
      if (backdropRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const handleKey = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      // MEH-1334: focus trap — sheet mode only (the sheet is modal-like; the
      // anchored popover stays a non-modal disclosure). Same Tab-loop idiom
      // as LoginPromptModal.
      if (!sheetActive || e.key !== "Tab") return;
      const focusables = tabStops(panelRef.current);
      if (!focusables.length) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      // MEH-3271: focus outside the sheet is pulled back in, both directions.
      const outside = !panelRef.current?.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current || outside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || outside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("mousedown", handleClick);
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      window.removeEventListener("keydown", handleKey);
    };
  }, [open, sheetActive]);

  // MEH-4467: the sheet covers the page like any other, so the phone's Back
  // closes it. The anchored panel does not, and Back stays the page's.
  useBackCloses(sheetOpen, () => {
    setOpen(false);
    triggerRef.current?.focus();
  });

  // Sheet mode: move focus INTO the sheet on open so the trap has a subject;
  // Esc (above) returns it to the trigger.
  useEffect(() => {
    if (sheetOpen) panelRef.current?.focus?.();
  }, [sheetOpen]);

  // Deliberate exception (MEH-4467): react-hooks/refs reads any ref handed to
  // a function as a render-time read, and cloneElement only attaches it. A
  // callback ref is flagged the same way; state instead of the ref would add a
  // render per mount on every card that carries a badge popover.
  // eslint-disable-next-line react-hooks/refs -- cloneElement attaches the ref, it never reads .current
  const triggerEl = cloneElement(trigger, {
    ref: triggerRef,
    id: triggerId,
    // MEH-2622: a long press on the trigger pill must not start an iOS text
    // selection (or its callout menu). On the trigger only — the anchored
    // panel's text stays selectable on desktop.
    className: `${trigger.props?.className ?? ""} select-none [-webkit-touch-callout:none]`.trim(),
    onClick: (e) => {
      // Built-in card-Link safety (S12 §03 "first tap shows, never
      // navigates"): the trigger is interactive in its own right — never
      // let the tap bubble into a wrapping Link/card handler.
      e.stopPropagation();
      e.preventDefault();
      trigger.props?.onClick?.(e);
      // Presentation decided at tap time, OUTSIDE the state updater —
      // updaters must stay pure (adversarial-review fix; StrictMode
      // double-invokes them).
      const next = !open;
      if (next) {
        setSheetActive(
          sheetOnMobile &&
            typeof window !== "undefined" &&
            window.matchMedia("(max-width: 1023px)").matches,
        );
      }
      setOpen(next);
    },
    // aria-haspopup="true" means "menu" to assistive tech, so a tooltip-kind
    // panel announced itself as a menu that arrow keys could not walk. A
    // dialog (or a panel that becomes the mobile dialog sheet) says "dialog";
    // a plain toggletip carries aria-expanded only — the WAI-ARIA disclosure
    // pattern.
    "aria-haspopup":
      role === "dialog" || sheetOnMobile ? "dialog" : undefined,
    "aria-expanded": open,
  });

  const panel = open && (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- the onClick only stops a portalled click bubbling to the card (MEH-2622); it is not an action
    <span
      ref={panelRef}
      role={sheetActive ? "dialog" : role}
      aria-modal={sheetActive ? "true" : undefined}
      aria-labelledby={triggerId}
      tabIndex={sheetActive ? -1 : undefined}
      data-testid={contentTestId}
      // MEH-2622: a portalled panel (sheet AND overlay — both deliberately) is
      // no longer a DOM descendant of the card, but React still bubbles its
      // clicks up the component tree — straight into ProducerCard's
      // handleRootClick, which navigates. Stop them here.
      onClick={portalled ? (e) => e.stopPropagation() : undefined}
      // MEH-1592: overlay coordinates are measured viewport values, so they are
      // applied inline rather than as classes. `insetInlineStart` keeps the
      // horizontal axis logical (RTL-correct) — no physical left/right.
      style={
        overlayActive
          ? {
              top: pos ? `${pos.top}px` : 0,
              insetInlineStart: pos ? `${pos.start}px` : 0,
              visibility: pos ? "visible" : "hidden",
              transformOrigin: pos?.origin,
            }
          : undefined
      }
      className={
        sheetActive
          ? // MEH-2622: select-none + no touch-callout — on iOS a long press
            // on the sheet selected it and the page behind it, painting the
            // whole screen in the blue selection tint (Sapir's screenshots).
            // MEH-4467: a long list, or enlarged text, scrolls inside: the
            // sheet used to grow past the top of the screen with its ✕.
            `vv-pin enter-sheet fixed inset-x-0 bottom-0 z-popover-sheet block max-h-[85dvh] overflow-y-auto overscroll-contain select-none [-webkit-touch-callout:none] rounded-t-xl border-t border-border bg-surface p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] shadow-xl text-sm text-text leading-relaxed text-start ${sheetContentClassName}`
          : overlayActive
            ? // Same visual as the anchored panel; `fixed` + measured offsets
              // replace `absolute` + the placement classes. z unchanged at 800
              // (rtl.md ledger) — portalling to <body> already lifts it out of
              // the card's overflow-hidden and its stacking context.
              // enter-popover only once measured: its first frame is scaled
              // down, and a scaled panel would be measured too small.
              `${pos ? "enter-popover " : ""}fixed z-popover block bg-surface border border-border rounded-md shadow-lg p-3 text-xs text-text leading-relaxed text-start ${contentClassName}`
            : `enter-popover absolute ${PLACEMENT_CLASSES[placement] ?? PLACEMENT_CLASSES.bottom} z-popover bg-surface border border-border rounded-md shadow-lg p-3 text-xs text-text leading-relaxed text-start ${contentClassName}`
      }
    >
      {sheetActive && closeLabel ? (
        // MEH-3271 (Sapir 18/11): a row of its own above the content, so the
        // ✕ never covers a caller's first line whatever it renders.
        <span className="flex justify-end -mt-2 -me-2 mb-1">
          <button
            type="button"
            aria-label={closeLabel}
            // Prefix, not suffix: E2E counts panels with
            // [data-testid^="badge-tooltip-"], which a suffix would match.
            data-testid={contentTestId ? `close-${contentTestId}` : undefined}
            onClick={() => {
              setOpen(false);
              triggerRef.current?.focus();
            }}
            className="w-11 h-11 inline-flex items-center justify-center rounded-full text-text hover:bg-green-50 transition-colors"
          >
            <X size={18} weight="regular" aria-hidden="true" />
          </button>
        </span>
      ) : null}
      {children}
    </span>
  );

  // MEH-2622: the sheet's backdrop. Portalled with the panel (see below).
  // z per the app ledger: sheet family above the global header (1050),
  // below Toaster (2000) — matches FilterSheet.
  const backdrop = sheetOpen && (
    <span
      ref={backdropRef}
      aria-hidden="true"
      data-testid={contentTestId ? `${contentTestId}-backdrop` : undefined}
      onClick={(e) => {
        e.stopPropagation();
        setOpen(false);
        // MEH-3271: the sheet took focus on open; closing it by the backdrop
        // used to leave focus on a node that is gone.
        triggerRef.current?.focus();
      }}
      className="fixed inset-0 z-popover-sheet-scrim bg-black/40 enter-scrim select-none [-webkit-touch-callout:none] [-webkit-tap-highlight-color:transparent]"
    />
  );

  return (
    <span ref={wrapRef} className="relative inline-block">
      {triggerEl}
      {/* MEH-1592: overlay mode portals the panel to <body> so no ancestor's
          `overflow-hidden` can clip it and no ancestor stacking context can
          trap it.
          MEH-2622: the mobile sheet (panel + backdrop) is portalled for the
          same reason. Rendered in place, `position: fixed` resolves against
          the nearest ancestor with a transform — ProducerCard's
          `active:scale-[0.98]`, which iOS holds during a long press — so the
          sheet opened INSIDE the 160px card instead of at the screen bottom.
          The default anchored mode keeps the panel in place — unchanged. */}
      {portalled && typeof document !== "undefined" ? (
        createPortal(
          <>
            {backdrop}
            {panel}
          </>,
          document.body,
        )
      ) : (
        panel
      )}
    </span>
  );
}
