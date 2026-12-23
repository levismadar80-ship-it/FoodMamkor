// @ts-check
"use client";

import { acquireScrollLock } from "@/lib/scroll-lock";
import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal, flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import { X } from "@phosphor-icons/react";

import { TOGGLE_CHIPS } from "@/lib/map-chips";
import { FILTER_AXES } from "@/lib/filter-taxonomy";
import { chipIcon } from "@/lib/chip-icons";
import { BADGE_CONFIG } from "@/lib/badges";
import { useBadgeCopy } from "@/lib/use-badge-copy";
import { useChipCopy } from "@/lib/use-chip-copy";
import { SwitchTrack } from "@/components/ui/Switch";
import Pressable from "@/components/ui/Pressable";
import Button from "@/components/ui/Button";

/**
 * Module:   FilterSheet
 * Purpose:  MEH-1075 /map filter IA — the grouped filter surface opened by
 *           the "סינון" button on the /map quick-chip row. Mobile (below lg,
 *           matching the /map shell switch): bottom sheet with backdrop +
 *           drag-down close, portaled to <body>. Desktop (lg+): panel
 *           anchored under the trigger (the caller wraps trigger + sheet in
 *           a `relative` container). Toggles write the SHARED chipState
 *           immediately via onToggleChip — there is no staged draft state;
 *           the apply button only closes the sheet (results are already live).
 * Does NOT: own filter state or fetch producers (useMapFilters.js does —
 *           including the has_delivery→LocationModal flow, which the
 *           caller's onToggleChip must route through); render the quick-chip
 *           row or the "סינון" trigger button (FilterChipsBar.jsx does);
 *           touch the producer-list bottom sheet (MapBottomSheet.jsx, z-600).
 * Related:  frontend/app/[locale]/map/state/useMapFilters.js:94-106 (the
 *           shared toggle handler), frontend/lib/map-chips.js (TOGGLE_CHIPS
 *           group metadata), frontend/components/AccountSheet.jsx:40-68
 *           (focus-trap pattern source).
 * History:  MEH-1075 (creation); MEH-1418 (per-toggle Phosphor icon + muted
 *           explainer line); MEH-1423 (chip+paragraph → full-width row+Switch;
 *           subtext narrowed from all 7 toggles to the 3 unfamiliar terms —
 *           kosher · verified · grass_fed — so the sheet fits one 375px screen);
 *           MEH-1478 (diet group → 2-col pill grid; service group reordered
 *           verified → משלוח — layout only, TOGGLE_CHIPS untouched. That chip
 *           read "רישוי מאומת" then and reads "מאומת" since MEH-2214; the
 *           ORDER is what this line records, and it is unchanged);
 *           MEH-1481 (desktop-only density: rows+pills min-h 36px, 13px labels,
 *           tighter gaps + capped scroll body + sticky footer — all lg:-gated,
 *           mobile byte-identical); MEH-1507 (Label Scope Contract: diet group
 *           reverts from the MEH-1478 pill grid to full-width rows so every diet
 *           term shows its scope-explicit subtext; subtext source moved from the
 *           SUBTEXT_KEYS/BADGE_CONFIG narrowing to per-chip contract metadata);
 *           MEH-2169 (one screen: the 5 diet subtexts collapse into ONE group-level
 *           scope line + the diet group returns to the MEH-1478 2-col pill grid;
 *           every remaining per-row subtext becomes an ⓘ tap-Popover; aria-live on
 *           the apply count). MEH-1507's disclosure guarantee is preserved in both
 *           forms — nothing became undiscoverable, it moved from a permanent
 *           paragraph to a group line / an on-demand bubble.
 *           MEH-4237 (Sapir 3/12): group order service → ordering → diet →
 *           quality → offers; events/workshops share the offers heading; each
 *           row's explanation is printed under its label instead of an ⓘ.
 */

// Sheet section order per spec: תזונה · מקור ואיכות · שירות ואמון.
// MEH-3824: the offer switches lead (Sapir 25/11, the mock she picked). On
// /producers these groups have no chips, so they render nothing there.
// MEH-4222 (Sapir 3/12): «איך מקבלים» (service) then «איך מזמינים» (ordering)
// lead the listing groups — the two questions the visitor asked, kept apart.
// MEH-4237 (Sapir 3/12): the two questions every visitor asks lead, then diet,
// then «מקור ואיכות»; the map-only offer switches close the sheet. Booking,
// Wolt and Airbnb all open their filter panels on the fulfilment / booking
// questions and leave promotions to the end.
// MEH-4368: «סגנון מטבח» follows diet: both answer «what food», and a style
// pill is the same compact form as a diet pill.
const GROUP_ORDER = ["service", "ordering", "diet", "cuisine", "quality", "offers"];
// MEH-4237: a heading over a single row says nothing the row does not, so the
// event/workshop switches (`happenings`) render inside the offers group under
// ONE heading, «מה קורה אצל בתי העסק» (filters.sheet.group_offers — the home
// section's existing words). The axes keep their own `group` in FILTER_AXES.
const GROUP_MEMBERS = { offers: ["offers", "happenings"] };

// MEH-1507 — Label Scope Contract: each chip carries its own scope-explicit
// `subtext` (lib/filter-taxonomy.js FILTER_AXES). grass_fed reads "לפי הצהרת בית
// העסק"; the trust rows (kosher · verified) have no contract subtext of their own,
// so they fall back to the BADGE_CONFIG tooltip MEH-1418 wired (has_delivery has
// neither → nothing to disclose, unchanged).
//
// MEH-2169 moved the resolved string behind an ⓘ Popover; MEH-4237 prints it
// under the row's label again (one line, text-xs). The diet axes no longer consult this
// at all: their five subtexts were the same sentence with one word swapped, so the
// group says it once (filters.sheet.diet_scope) and the pills carry none.
function chipSubtext(chip, withBadgeCopy) {
  if (chip.key === "pickup_points") return null;
  // MEH-2740: badge tooltips live in messages (`badges.<key>.tooltip`).
  const text = chip.subtext ?? withBadgeCopy(BADGE_CONFIG[chip.key])?.tooltip ?? null;
  // MEH-4237: printed as lines one under another, the badge tooltips' closing
  // period read unlike the axis subtexts (which have none). Dropped here only.
  return text ? text.replace(/\.$/, "") : null;
}

// MEH-1478: within-group render order. Default = TOGGLE_CHIPS array order; the
// service group leads with the verified chip ("מאומת" since MEH-2214, which
// renamed the label without touching this order) and trails with "משלוח"
// (has_delivery) per spec — a FilterSheet-LOCAL presentation reorder that leaves
// lib/map-chips.js TOGGLE_CHIPS untouched (scope lock: the array order there
// still drives /producers + every other consumer).
// MEH-2046: pickup_points appended AFTER has_delivery, so the MEH-1478 order
// above (verified leads, משלוח trails) is extended rather than disturbed — and
// the sheet's service group now mirrors the promoted row's pairing
// (משלוח then איסוף עצמי) instead of splitting the two apart.
const GROUP_CHIP_ORDER = {
  // MEH-4222: on_site left (folded into pickup_points, Sapir 03/12).
  service: ["has_delivery", "pickup_points"],
  ordering: ["site_orders", "open_for_orders_now"],
  quality: ["verified", "kosher"],
};
// MEH-1862: the chip SET is now a parameter, so /producers can mount this sheet
// with its own axes. `source` defaults to TOGGLE_CHIPS, which is what /map has
// always passed implicitly — that surface is unchanged in behaviour and output.
//
// A key absent from GROUP_CHIP_ORDER sorts AFTER every enumerated one, keeping
// array order among themselves — so a surface-specific chip appended to a group
// this map does not enumerate (/producers' open_for_orders_now in `service`)
// lands last instead of jumping the explicit verified → has_delivery order.
//
// `order.length`, not a raw `indexOf`. The first version of this used the bare
// difference and a comment asserting that -1 was "a stable tie": that is only
// true when BOTH keys are missing. With one present, `-1 - 0 = -1` sorts the
// UNTRACKED key FIRST — the exact inverse of the intent. Measured on the built
// app before the fix: the service group rendered open_for_orders_now ahead of
// verified and has_delivery, contradicting producer-filters.js:118-120, which
// puts that chip last on purpose ("it reads as a refinement of the durable
// attributes above rather than as a peer of them"). Infinity is not used
// either — `Infinity - Infinity` is NaN, which is an invalid comparator the
// moment a group has two untracked keys.
function chipsForGroup(group, source) {
  const members = GROUP_MEMBERS[group] ?? [group];
  // MEH-4379: a refinement axis (`parent`) is never a row of its own; it is
  // drawn under its parent's row (see the quality rows below).
  const chips = source.filter(
    (chip) => members.includes(chip.group) && !FILTER_AXES[chip.key]?.parent,
  );
  const order = GROUP_CHIP_ORDER[group];
  if (!order) return chips;
  const rank = (key) => {
    const i = order.indexOf(key);
    return i === -1 ? order.length : i;
  };
  return [...chips].sort((a, b) => rank(a.key) - rank(b.key));
}

// MEH-3271: the breakpoint where the sheet becomes the anchored desktop panel
// (the `lg:` classes below).
const DESKTOP_QUERY = "(min-width: 1024px)";

// MEH-4237: the desktop panel's height cap, and the gap it keeps from the
// window's bottom edge. The floor keeps a few rows usable on a short window.
const PANEL_MAX_HEIGHT = 600;
const PANEL_BOTTOM_GAP = 16;
const PANEL_MIN_HEIGHT = 240;

// Drag-down distance (px) on the mobile handle that dismisses the sheet.
const DRAG_CLOSE_PX = 80;

// z-[1200] per the /map token ledger (.claude/rules/rtl.md): above
// controls/BottomNav (1000) and the cookie banner (1100), below chat (9999).
// A stable default: a fresh [] per render would change on every render.
const NO_RAIL_KEYS = [];

export default function FilterSheet({
  open,
  onClose,
  chipState,
  onToggleChip,
  resultCount,
  onClearAll,
  beforeGroups = null,
  // Shown at every width, above beforeGroups (e.g. /producers' phone sort, MEH-3080).
  leading = null,
  separatePhoneFulfillment = false,
  // The width where the page's own phone row (and the header's city button)
  // stops. /map keeps its phone layout up to lg, so it passes 1024 (MEH-3080).
  phoneBelow = 768,
  // Choices the page's phone row already shows (the service chips): below
  // `phoneBelow` the sheet leaves them out, so no choice is offered twice
  // (MEH-3080, Sapir 15/12). A lit one stays in the applied-filters row.
  railKeys = NO_RAIL_KEYS,
  // The page has its own city dialog that also picks delivery/pickup at
  // every width (/producers desktop row, MEH-3080): the sheet leaves both out.
  areaPickerOutside = false,
  onClearAllPhone = undefined,
  serviceExtra = null,
  title = undefined,
  clearLabel = undefined,
  // MEH-1862: which axes this mount offers. Defaults to the /map set so the
  // existing call site (FilterChipsBar.jsx:96) is unchanged.
  chips = TOGGLE_CHIPS,
  // MEH-2537: which edge of the trigger the lg+ panel aligns to. "end" (the
  // default, /map and /producers) suits a trigger at the row's inline-end;
  // home's trigger LEADS its row, so it aligns to "start" or the panel would
  // run off the screen's right edge in RTL.
  align = "end",
}) {
  const t = useTranslations();
  const withBadgeCopy = useBadgeCopy();
  // MEH-2748: registry chips carry no words; attach label/subtext from messages.
  const withChipCopy = useChipCopy();
  const panelRef = useRef(null);
  const dragStartY = useRef(null);

  const focusables = () => {
    if (!panelRef.current) return [];
    const all = [
      ...panelRef.current.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])'),
    ];
    // MEH-3271: the ✕ is phone-only (lg:hidden). On desktop it is
    // display:none, so as the first focusable it swallowed the initial focus
    // and broke the Tab trap's first stop. Found by the fresh reviewer.
    const desktop = typeof window !== "undefined" && window.matchMedia?.(DESKTOP_QUERY).matches;
    return desktop ? all.filter((el) => !el.hasAttribute("data-phone-only")) : all;
  };

  // REUSES: frontend/components/AccountSheet.jsx:40-68 — modal a11y, split in
  // two effects (PR #1565 review): focus capture/restore keys on [open] ONLY,
  // so a caller re-render that recreates onClose (chipState changes on every
  // toggle) can't tear this down and yank focus back to the first chip
  // mid-interaction.
  useEffect(() => {
    if (!open) return;
    const prevActive = document.activeElement;
    focusables()[0]?.focus();
    return () => {
      if (prevActive instanceof HTMLElement) prevActive.focus();
    };
  }, [open]);

  // Escape closes, Tab is trapped inside the panel.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") return onClose();
      if (e.key !== "Tab") return;
      const list = focusables();
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      // MEH-3271: focus that has left the panel (a click on the scrim, a
      // removed element) is pulled back in, not allowed to walk the page.
      const outside = !panelRef.current?.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || outside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || outside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // MEH-2837: while the MOBILE sheet is open the page behind does not scroll
  // (the panel also has overscroll-contain, so its own scroll never chains to
  // the page). Same overflow-hidden lock as KashrutBadgeStrip / ProductSheet;
  // restored on close. Desktop's anchored panel leaves the page alone.
  useEffect(() => {
    if (!open || window.matchMedia("(min-width: 1024px)").matches) return undefined;
    return acquireScrollLock(document.documentElement);
  }, [open]);

  // History should restore the filters, not a temporary sheet that was open
  // on the page we left. Keep the dismiss behavior identical on every route.
  useEffect(() => {
    if (!open) return undefined;
    // Commit the dismissal before the router caches this page. Otherwise
    // Forward can bring back the still-open sheet from the hidden tree.
    const onHistory = () => flushSync(() => onClose());
    window.addEventListener("popstate", onHistory, true);
    return () => window.removeEventListener("popstate", onHistory, true);
  }, [open, onClose]);

  // The listener above can miss its popstate: the router may hide the page
  // (React Activity) before the event reaches it, and hiding runs this
  // component's effect cleanups, which removes the listener mid-dispatch.
  // The sheet then stayed open in the hidden tree and came back on Forward.
  // So a sheet that is open when its page is hidden closes itself. Keyed on
  // [open] only: a caller that recreates onClose every render must not close
  // the sheet by re-running this effect.
  // Armed in a microtask, so React's dev StrictMode re-run of the effect
  // cannot close a sheet that just opened: for a sheet opened by a click, as
  // every caller does, cleanup + setup run in the same task.
  // Not in an animation frame (MEH-4711): a Back that lands before the next
  // frame, on a busy phone or a loaded CI machine, found the sheet unarmed,
  // and Forward brought it back open. A microtask always runs before the next
  // event does.
  const closeRef = useRef(onClose);
  useLayoutEffect(() => { closeRef.current = onClose; }, [onClose]);
  useLayoutEffect(() => {
    if (!open) return undefined;
    let armed = false;
    queueMicrotask(() => { armed = true; });
    return () => {
      if (armed) closeRef.current?.();
    };
  }, [open]);

  // MEH-4237: the desktop panel's class cap (600px, or the viewport less
  // 220px) assumes the trigger sits near the top. On /map it sits lower, and a
  // full sheet ran 10px past the window's bottom edge. Cap it by where it
  // actually starts — the same viewport measure as ui/Popover.jsx.
  // REUSES: frontend/components/ui/Popover.jsx:138 — measure, then clamp.
  useLayoutEffect(() => {
    if (!open || !window.matchMedia(DESKTOP_QUERY).matches) return undefined;
    const fit = () => {
      const el = panelRef.current;
      if (!el) return;
      const room = window.innerHeight - el.getBoundingClientRect().top - PANEL_BOTTOM_GAP;
      el.style.maxHeight = `${Math.max(PANEL_MIN_HEIGHT, Math.min(PANEL_MAX_HEIGHT, room))}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open]);

  if (!open) return null;

  // MEH-1075 adversarial-review fix: on /map the mobile trigger lives inside
  // the sticky filter bar (MapClient.jsx:456), whose `backdrop-blur` makes it
  // the CONTAINING BLOCK for fixed descendants and traps z-[1200] inside the
  // bar's z-[50] stacking context — an in-place `fixed` sheet renders clipped
  // inside the bar, below the map controls. Below lg, portal the overlay to
  // <body>. Safe to read matchMedia during render: `open` is only ever set by
  // a client-side click, so this branch never runs on the server. Desktop
  // (lg+) stays in place — the anchored panel needs the trigger's `relative`
  // wrapper. Breakpoint is lg (1024), NOT md: the /map shells switch at lg
  // (MapClient.jsx `hidden lg:grid` / `lg:hidden`), so the backdrop-blur bar
  // is live through 768–1023px — an md boundary would leave tablets with a
  // clipped un-portaled backdrop (PR #1565 review). All responsive classes
  // below use lg: to match. (Resize while open is a cosmetic edge; reopen
  // recovers.)
  const isDesktop =
    typeof window !== "undefined" &&
    window.matchMedia("(min-width: 1024px)").matches;

  const phoneHasAreaPicker = separatePhoneFulfillment && window.matchMedia(`(max-width: ${phoneBelow - 1}px)`).matches;

  const onHandleTouchStart = (e) => {
    dragStartY.current = e.touches[0].clientY;
  };
  const onHandleTouchEnd = (e) => {
    if (dragStartY.current == null) return;
    const dy = e.changedTouches[0].clientY - dragStartY.current;
    dragStartY.current = null;
    if (dy > DRAG_CLOSE_PX) onClose();
  };

  // One diet pill — shared by the any-product grid and the 100% grid
  // (MEH-1508 chunk 3ב-2 split the group in two; the pill itself is the
  // MEH-2169 form, unchanged). `extraClass` sizes the pill in the 100% cell;
  // `describedBy` points it at the explanation line printed under it (MEH-4237).
  const renderDietPill = (chip, extraClass = "", describedBy = undefined) => {
    const active = !!chipState[chip.key];
    const icon = chipIcon(chip.key);
    return (
      <Pressable
        key={chip.key}
        type="button"
        role="switch"
        aria-checked={active}
        aria-describedby={describedBy}
        data-testid={`chip-${chip.key}`}
        onClick={() => onToggleChip(chip.key)}
        // whitespace-nowrap: the card requires single-line pills at
        // both densities. The longest diet label is "ללא סוכר מוסף";
        // measured widths are in the PR body. nowrap makes a future
        // longer label overflow VISIBLY (one pill wider than its
        // column) instead of silently growing every pill's height,
        // which is the failure this constraint exists to catch.
        className={`flex items-center justify-center gap-1.5 min-h-touch lg:min-h-[36px] rounded-full border px-2.5 py-2 lg:py-1 text-sm lg:text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${extraClass} ${
          active
            ? "bg-primary text-white border-primary"
            : "bg-surface text-text border-border hover:border-primary"
        }`}
      >
        {icon && <span aria-hidden="true">{icon}</span>}
        {chip.label}
      </Pressable>
    );
  };

  // A lone diet option is a switch like delivery/pickup; multiple
  // options keep the compact comparison grid. Both preserve aria-checked.
  const renderSwitchRow = (chip, subtext = null, describedBy = undefined) => {
    const active = !!chipState[chip.key];
    const icon = chipIcon(chip.key);
    return (
      <Pressable
        type="button"
        role="switch"
        aria-checked={active}
        // MEH-4237: the name is the label alone; the explanation
        // below is the description, not part of the name.
        aria-label={chip.label}
        aria-describedby={subtext ? `chip-subtext-${chip.key}` : describedBy}
        // MEH-1862: same locator ChipScrollRow's consumers already
        // query (docs/E2E-LOCATORS.md).
        data-testid={`chip-${chip.key}`}
        onClick={() => onToggleChip(chip.key)}
        className="flex w-full items-center justify-between gap-3 min-h-touch lg:min-h-[36px] py-1.5 lg:py-1 text-start rounded-md hover:bg-background-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors"
      >
        <span className="flex min-w-0 flex-col">
          <span className="flex items-center gap-2 text-sm lg:text-sm font-medium text-text">
            {icon && <span aria-hidden="true">{icon}</span>}
            {chip.label}
          </span>
          {/* MEH-4237: the explanation is printed under the label
              instead of behind an ⓘ (Booking, Airbnb and Wolt
              show it in place). Same string chipSubtext() always
              resolved (MEH-1507); has_delivery still has none. */}
          {subtext && (
            <span
              id={`chip-subtext-${chip.key}`}
              data-testid={`chip-subtext-${chip.key}`}
              className="text-xs font-normal text-fg-muted"
            >
              {subtext}
            </span>
          )}
        </span>
        <SwitchTrack on={active} focusRing={false} />
      </Pressable>
    );
  };

  const overlay = (
    <div>
      {/* Backdrop — dimmed scrim on mobile, invisible click-away layer on
          desktop (the anchored panel needs outside-click close, not dimming). */}
      <Pressable
        type="button"
        aria-label={t("filters.sheet.close_aria")}
        onClick={onClose}
        className="fixed inset-0 z-filter-sheet bg-black/40 lg:bg-transparent"
      />
      <div
        ref={panelRef}
        id="filter-sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="filter-sheet-title"
        dir="rtl"
        // MEH-1945: the panel's bottom padding moves ONTO the sticky footer
        // below. `position: sticky; bottom-0` resolves against the scrollport —
        // the container's PADDING box — so a padding-bottom here parks the
        // footer that many px above the sheet's edge, with body content
        // scrolling through the gap. Measured at 390×844 rather than reasoned:
        // with the container's pb restored to 32px the footer's bottom lands at
        // 812 against a 844 viewport and a 844 panel edge; at pb-0 it lands at
        // 844, flush. The safe-area inset still has to be paid — it is paid by
        // the footer's own pb, where it sits UNDER the footer instead of under
        // a scrolling body. lg: restores the container pad: the anchored
        // desktop panel has no safe-area to clear and no notch to sit in.
        className={`vv-pin fixed inset-x-0 bottom-0 z-filter-sheet rounded-t-xl border-t border-border bg-background p-4 pb-0 max-h-[80dvh] overflow-y-auto overscroll-contain lg:absolute lg:inset-x-auto lg:bottom-auto lg:top-full ${align === "start" ? "lg:start-0" : "lg:end-0"} lg:mt-2 lg:w-80 lg:rounded-xl lg:border lg:shadow-lg lg:max-h-[min(600px,calc(100svh-220px))] lg:pb-4`}
      >
        {/* Drag handle — mobile-only close affordance (MapBottomSheet 44×5 chrome). */}
        <div
          className="flex justify-center pb-2 cursor-grab lg:hidden"
          onTouchStart={onHandleTouchStart}
          onTouchEnd={onHandleTouchEnd}
          aria-hidden="true"
        >
          <div className="w-11 h-[5px] rounded-full bg-[#D4C5A9]" />
        </div>

        {/* MEH-3271 (Sapir 18/11): a visible close on the phone sheet — the
            drag handle and the scrim are not discoverable, and WCAG 2.2 2.5.7
            wants a non-drag way out. end-3 mirrors the X to the reading end
            (rtl.md MEH-2038); the title reserves 12 + 44 − 16 = 40px → pe-11. */}
        <Pressable
          type="button"
          onClick={onClose}
          aria-label={t("filters.sheet.close_aria")}
          data-testid="filter-sheet-close"
          data-phone-only
          className="absolute top-3 end-3 w-11 h-11 rounded-full flex items-center justify-center text-text hover:bg-green-50 transition-colors lg:hidden"
        >
          <X size={18} weight="regular" aria-hidden="true" />
        </Pressable>

        <h2 id="filter-sheet-title" className="font-headline-md text-lg font-bold text-text m-0 pe-11 lg:pe-0">
          {title ?? t("filters.sheet.title")}
        </h2>

        {leading}
        {!phoneHasAreaPicker && beforeGroups}

        {GROUP_ORDER.map((group) => {
          const groupChips = chipsForGroup(group, chips)
            .filter(chip => !(phoneHasAreaPicker || areaPickerOutside) || (chip.key !== "has_delivery" && chip.key !== "pickup_points"))
            .filter(chip => !phoneHasAreaPicker || !railKeys.includes(chip.key))
            .map(withChipCopy);
          // MEH-1862 (5-state rule, 0 items): a group with no chips renders
          // NOTHING — not a bare heading. This is reachable, not defensive
          // padding: /producers has no grass_fed, and its diet axes are
          // runtime-gated (DIET_CHIP_MIN, MEH-1934), so a group can empty out
          // on real data. On /map every group is populated, so this branch
          // never fires there and that surface is unchanged.
          if (!groupChips.length && !(group === "service" && serviceExtra)) return null;
          // MEH-1508 chunk 3ב-2: the diet group splits on the contract scope —
          // the any-product pills sit under the group scope line, the
          // business-scope 100% pills after it (see the diet block below).
          const dietAnyProduct =
            group === "diet" ? groupChips.filter((chip) => chip.scope === "any-product") : [];
          const dietDeclared =
            group === "diet" ? groupChips.filter((chip) => chip.scope !== "any-product") : [];
          return (
          <div key={group}>
            {/* MEH-1481: desktop-only density — tighter top/bottom gaps on lg+
                (mobile mt-4/mb-1 byte-identical). */}
            <h3 className="text-sm font-medium text-fg-muted mt-2 mb-1 lg:mt-2 lg:mb-0.5">
              {t(`filters.sheet.group_${group}`)}
            </h3>
            {/* MEH-2169 — the diet group's ONE scope line, replacing five per-row
                paragraphs. MEH-1507 gave each diet axis a subtext of the form
                "עסקים עם מוצרים <X> בקטלוג"; across טבעוני · צמחוני · ללא גלוטן ·
                ללא לקטוז · ללא סוכר מוסף that is the same sentence five times with
                one word swapped, i.e. ~5 wrapped lines of height carrying one fact.
                Said once at group level it is the SAME disclosure: the any-product
                scope MEH-293 introduced is still stated on the surface, before the
                controls it governs, and is still impossible to miss — which is the
                property MEH-1507 exists to protect, not the per-row placement.
                Renders INSIDE the `groupChips.length` guard above, so a diet group
                emptied by runtime gating (/producers, MEH-1934 DIET_CHIP_MIN, and
                MEH-2170 next) cannot leave an orphan scope line explaining nothing —
                the 5-state 0-items branch covers the line and the heading together. */}
            {group === "diet" ? (
              <>
                {/* MEH-2677: no business-scope diet axis is offered any more
                    (the 100% pair is badge-only), so today the block below holds
                    every diet pill; the split stays for any future one.
                    MEH-1508 chunk 3ב-2 (decision 03/11) — the scope line governs
                    ONLY the any-product pills. «עסקים שיש להם מוצרים כאלה בקטלוג»
                    is false for the 100% pair: the backend matches ?vegan_all on
                    the declaration alone (producer_listing.py), so a business
                    with zero marked products qualifies. The line and the pills it
                    describes therefore share one block, and the 100% pills
                    (scope `business`) render AFTER it, outside it — ordering
                    only, no new heading, no new copy. The split keys on the
                    contract's own `scope` field, so a future diet axis lands on
                    the right side of the line by declaring its scope.
                    5-state: the block (line included) renders only when at least
                    one any-product pill survives runtime gating, so the line can
                    never sit orphaned above the 100% pair alone. */}
                {dietAnyProduct.length > 0 && (
                  <div>
                    <p id="filter-diet-scope" className="text-xs text-fg-muted m-0 mb-1 lg:mb-0.5">
                      {t("filters.sheet.diet_scope")}
                    </p>
                    {/* MEH-2169 — the diet axes return to the MEH-1478 2-col pill GRID
                       (grid-template-columns: repeat(2, minmax(0,1fr))). MEH-1507 had
                       reverted that grid to full-width rows for one reason only: a row
                       can carry a subtext line and a pill cannot. The group line above
                       removes that reason, so the compact form comes back and takes ~5
                       rows' worth of height out of the sheet.
                       DELIBERATE DEVIATION from MEH-1478, which used `aria-pressed`:
                       these stay role="switch" + aria-checked, like the sibling rows.
                       Not cosmetic — __tests__/ProducersFilterSheet.test.jsx:203-204
                       reads `chip-gluten_free`'s aria-checked on the /producers mount of
                       THIS component, and that file is outside this card's scope. Keeping
                       the ARIA identical also keeps "live-apply toggle" one vocabulary
                       across the sheet; only the visual form differs between the two
                       groups. Icon (aria-hidden) + label centred, label stays the
                       accessible name; data-testid preserved per docs/E2E-LOCATORS.md. */}
                    {dietAnyProduct.length === 1
                      ? renderSwitchRow(dietAnyProduct[0], null, "filter-diet-scope")
                      : <div className="grid grid-cols-2 gap-1.5 lg:gap-1" data-testid="filter-diet-any-grid">
                          {dietAnyProduct.map((chip) => renderDietPill(chip))}
                        </div>}
                  </div>
                )}
                {dietDeclared.length > 0 && (
                  /* MEH-1508 chunk 3ב-2 — each 100% pill carries its evidence
                     (the contract `subtext`, «לפי הצהרת בית העסק») as a line
                     under the pill; MEH-4237 replaced the ⓘ the rows dropped. */
                  <div
                    className={`grid grid-cols-2 gap-1.5 lg:gap-1 ${dietAnyProduct.length > 0 ? "mt-1.5 lg:mt-1" : ""}`}
                  >
                    {dietDeclared.map((chip) => {
                      const subtext = chipSubtext(chip, withBadgeCopy);
                      return (
                        <div key={chip.key} className="flex min-w-0 flex-col">
                          {renderDietPill(chip, "min-w-0", subtext ? `chip-subtext-${chip.key}` : undefined)}
                          {subtext && (
                            <span
                              id={`chip-subtext-${chip.key}`}
                              data-testid={`chip-subtext-${chip.key}`}
                              className="text-xs text-fg-muted text-center"
                            >
                              {subtext}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            ) : group === "cuisine" ? (
              /* MEH-4368: the style pills, in the diet group's 2-col grid. No
                 scope line: a style is the business's own declaration, and
                 the heading already says what the pills are. Each style
                 renders only once a business in the catalog declared it
                 (gateMin 1), so the group heading never stands alone. */
              <div className="grid grid-cols-2 gap-1.5 lg:gap-1" data-testid="filter-group-cuisine">
                {groupChips.map((chip) => renderDietPill(chip))}
              </div>
            ) : (
            /* MEH-1507: the quality + service groups stay full-width ROWS —
                leading icon + label at the inline-start, a Switch at the
                inline-end, hairline divider between rows (divide-y). Each row is
                ONE role="switch" button (min-h 44px tap target); multi-select is
                unchanged. MEH-1478 service reorder (verified → משלוח) still
                applies via chipsForGroup. MEH-1481 desktop density preserved.
                REUSES: frontend/components/AlertPrefsPanel.jsx:165-186 — label+icon
                at start, role="switch" pill at end, knob start-1(off)→end-1(on)
                via logical insets (RTL-safe).
                MEH-4237: each row's explanation is printed under its label
                again (MEH-2169 had moved it behind an ⓘ). */
            <div className="divide-y divide-border">
              {groupChips.map((chip) => {
                const active = !!chipState[chip.key];
                const subtext = chipSubtext(chip, withBadgeCopy);
                return (
                  <div key={chip.key}>
                    {renderSwitchRow(chip, subtext)}
                    {/* MEH-4379: the refinements of this row («מהדרין ומעלה»,
                        «חלבי · בשרי · פרווה» under «כשרות מאומתת»), shown only
                        while the row is on. Closed: nothing renders, so the
                        sheet is unchanged for anyone who does not pick kosher.
                        Pills, like the diet group; the dairy three are one
                        exclusive set (applyAxisToggle), since a business has
                        one kitchen. */}
                    {active && (() => {
                      const children = chips
                        .filter((c) => FILTER_AXES[c.key]?.parent === chip.key)
                        .map(withChipCopy);
                      if (!children.length) return null;
                      return (
                        <div
                          role="group"
                          aria-label={chip.label}
                          data-testid={`chip-children-${chip.key}`}
                          className="flex flex-wrap gap-2 ps-6 pb-2"
                        >
                          {children.map((c) => renderDietPill(c))}
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
              {group === "service" && serviceExtra}
            </div>
            )}
          </div>
          );
        })}

        {/* Apply = close (state is shared + already applied live); count is the
            live client-side visibleProducers.length passed by the caller.
            Zero state keeps apply enabled — the clear link sits beside it.
            MEH-1481: the footer is STICKY to the bottom of this overflow-y-auto
            panel so apply + ניקוי הכל stay visible when the (capped) body
            scrolls — an opaque bg + top hairline hide the content scrolling
            under it. No structural change: the panel div is already the scroll
            container.
            MEH-1481 gated all of that behind lg: because its card scoped it to
            desktop — scope, not a product call. MEH-1945 un-gates it: mobile
            has the same Apply-visibility bug and worse, measured on #2690 at
            390×844 (scrollHeight 749 > clientHeight 674, footer at y=859 — off
            the viewport, reachable only by scrolling). Only the density values
            stay lg:-gated. `pb` carries the safe-area inset the panel gave up:
            the footer is the bottommost painted element now, so the notch
            clearance belongs to it. */}
        <div
          // MEH-1945: the guards for this footer (the vitest tripwires and
          // qa-meh1945-sticky-apply.mjs [deleted probe, docs/media-archive.md]) used to reach it as the panel's
          // lastElementChild. That is a POSITIONAL handle: append anything
          // after this div and both silently start asserting about a different
          // element — still green, no longer measuring the footer. Anchored to
          // identity instead, per docs/E2E-LOCATORS.md. Raised by the CI
          // adversarial reviewer on PR #2695.
          data-testid="filter-sheet-apply-footer"
          className="sticky bottom-0 -mx-4 mt-2 flex items-center gap-3 border-t border-border bg-background px-4 pt-2 pb-[calc(env(safe-area-inset-bottom)+8px)] lg:mt-2 lg:pt-3 lg:pb-1"
        >
          <Button size="sm" onClick={onClose} className="flex-1 lg:min-h-[36px]">
            {/* MEH-2169: the count is the sheet's only feedback that a toggle did
                anything — filters apply LIVE, so nothing else on this surface
                changes when a switch flips. Sighted users see the number move;
                without a live region a screen-reader user hears nothing at all.
                aria-live sits on the inner span, not the button: announcing the
                region does not disturb the button's accessible name, which the
                existing name-based queries and the footer guards rely on. */}
            <span aria-live="polite">
              {resultCount == null ? t("filters.sheet.apply_no_count") : t("filters.sheet.apply", { count: resultCount })}
            </span>
          </Button>
          <Pressable
            type="button"
            onClick={(phoneHasAreaPicker || areaPickerOutside) && onClearAllPhone ? onClearAllPhone : onClearAll}
            className="min-h-touch lg:min-h-[36px] text-primary text-sm lg:text-sm font-medium hover:opacity-80 transition"
          >
            {clearLabel ?? t("filters.sheet.clear")}
          </Pressable>
        </div>
      </div>
    </div>
  );

  return isDesktop ? overlay : createPortal(overlay, document.body);
}
