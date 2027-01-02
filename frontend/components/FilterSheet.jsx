// @ts-check
"use client";

import { acquireScrollLock } from "@/lib/scroll-lock";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useDialogEscape } from "@/hooks/useDialogFocus";
import { createPortal, flushSync } from "react-dom";
import { DISCOVERY_FILTER_ANCHOR_ID } from "@/lib/discovery-filter-anchor";
import { useTranslations } from "next-intl";
import { X } from "@phosphor-icons/react";

import { TOGGLE_CHIPS } from "@/lib/map-chips";
import { COMMON_ALLERGEN_KEYS, FILTER_AXES } from "@/lib/filter-taxonomy";
import { BADGE_CONFIG } from "@/lib/badges";
import { useBadgeCopy } from "@/lib/use-badge-copy";
import { useChipCopy } from "@/lib/use-chip-copy";
import { SupervisorFilterNote } from "@/components/KashrutSupervision";
import MoreAllergens from "@/components/MoreAllergens";
import FilterOption, { FilterOptionList } from "@/components/FilterOption";
import { facetCountFor, useHoldChoices } from "@/lib/use-facet-counts";
import FilterSheetSection from "@/components/FilterSheetSection";
import AllergenNote from "@/components/AllergenNote";
import Pressable from "@/components/ui/Pressable";
import Heading from "@/components/ui/Heading";
import Button from "@/components/ui/Button";
import useBackCloses from "@/lib/use-back-closes";
import useDragToClose from "@/lib/use-drag-to-close";
import { keepTabInside, tabStops } from "@/lib/tab-stops";
import { currentOpener, returnFocus } from "@/lib/opener";
import { scrollBehavior } from "@/lib/reduced-motion";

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
 *           MEH-3080 (Sapir 22/12): one kind of option for the whole panel
 *           (FilterOption) instead of pills beside switches, and a line and a
 *           strong heading per topic (FilterSheetSection).
 *           23/12 (Sapir): the explanations are behind an ⓘ again, opened in
 *           place under the option (FilterOption), not in a bubble.
 *           28/12 (Sapir): rows with a box instead of pills in two columns, and
 *           «השגחה של בד״ץ או רב» for «מי משגיח». Topics that rule a business out
 *           stand open; the rest open from their heading (FOLDED_GROUPS).
 */

// History of the section order; the one that holds is GROUP_ORDER below.
// MEH-3824: the offer switches lead (Sapir 25/11, the mock she picked). On
// /producers these groups have no chips, so they render nothing there.
// MEH-4222 (Sapir 3/12): «איך מקבלים» (service) then «איך מזמינים» (ordering)
// lead the listing groups — the two questions the visitor asked, kept apart.
// MEH-4237 (Sapir 3/12): the two questions every visitor asks lead, then diet,
// then source and quality; the map-only offer switches close the sheet. Booking,
// Wolt and Airbnb all open their filter panels on the fulfilment / booking
// questions and leave promotions to the end.
// MEH-4368: «סגנון מטבח» follows diet: both answer «what food», and a style
// pill is the same compact form as a diet pill.
// MEH-3080 (Sapir 22/12, «האם זה בסדר שהסינון ארוך כל כך»): six headings over six
// options read as a long form. «מתי?» opens the panel (the date, open on
// Saturday, open for orders now), and how to order and how to receive are one
// topic, «איך מזמינים ומקבלים».
// MEH-4467: the supervising bodies are a topic of their own, never under a kosher
// heading: some have no rabbinate certificate (lib/filter-taxonomy.js).
// MEH-4467 (Sapir 28/12): from what rules a business out to what only helps
// choose. When and how to receive, then kashrut, diet, who supervises, allergens,
// cuisine, and price with quality last. Who supervises stood between kashrut and
// diet, one closed topic between two open ones, and read as a fault (Sapir
// 1/1/2027): it is the first of the closed topics.
const GROUP_ORDER = ["when", "service", "kashrut", "diet", "supervisor", "allergens", "cuisine", "quality", "offers"];
// What rules a business out stands open; long lists that matter to a few, and what
// only narrows, wait closed behind their heading (it opens when one of their
// choices is on, and says how many are). The phone budget: e2e flow 76.
const FOLDED_GROUPS = ["supervisor", "allergens", "cuisine", "quality", "offers"];
// MEH-4237: a heading over a single row says nothing the row does not, so the
// event/workshop switches (`happenings`) render inside the offers group under
// ONE heading, «מה קורה אצל בתי העסק» (filters.sheet.group_offers — the home
// section's existing words). The axes keep their own `group` in FILTER_AXES.
const GROUP_MEMBERS = { offers: ["offers", "happenings"], service: ["service", "ordering"] };

// MEH-1507 — Label Scope Contract: each chip carries its own scope-explicit
// `subtext` (lib/filter-taxonomy.js FILTER_AXES). grass_fed reads "לפי הצהרת בית
// העסק"; the trust rows (kosher · verified) have no contract subtext of their own,
// so they fall back to the BADGE_CONFIG tooltip MEH-1418 wired (has_delivery has
// neither → nothing to disclose, unchanged).
//
// MEH-2169 moved the resolved string behind an ⓘ Popover, MEH-4237 printed it
// under the label, and since 23/12 (Sapir) an ⓘ opens it in place. The diet axes no longer consult this
// at all: their five subtexts were the same sentence with one word swapped, so the
// group says it once (filters.sheet.diet_scope) and the pills carry none.
function chipSubtext(chip, withBadgeCopy) {
  if (chip.key === "pickup_points") return null;
  // MEH-2740: badge tooltips live in messages (`badges.<key>.tooltip`).
  const text = chip.subtext ?? withBadgeCopy(BADGE_CONFIG[chip.key])?.tooltip ?? null;
  // MEH-4237: the badge tooltips' closing period reads unlike the axis subtexts
  // (which have none), and both sit behind the same ⓘ. Dropped here only.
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
  when: ["open_for_orders_now", "open_saturday"],
  service: ["has_delivery", "pickup_points", "delivery_nationwide", "free_delivery", "site_orders", "accessible_entrance"],
  kashrut: ["kosher", "no_kashrut_certificate"],
  quality: ["price_30", "price_50", "well_rated", "verified", "grass_fed"],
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
const PANEL_MAX_HEIGHT = 720;
const PANEL_BOTTOM_GAP = 16;
const PANEL_MIN_HEIGHT = 240;
// The pinned bar between the header and the panel, with the gap under it.
const PANEL_BAR_HEIGHT = 62;

/** The line that explains every choice of a topic. */
const GROUP_NOTE_ID = { supervisor: "filter-supervisor-note", allergens: "filter-allergens-note" };

/** The apply button's sentence per list. */
const APPLY_KEY = {
  businesses: "filters.sheet.apply",
  events: "filters.sheet.apply_events",
  experiences: "filters.sheet.apply_experiences",
  bags: "filters.sheet.apply_bags",
  products: "filters.sheet.apply_products",
};

// z-[1200] per the /map token ledger (.claude/rules/rtl.md): above
// controls/BottomNav (1000) and the cookie banner (1100), below chat (9999).
// A stable default: a fresh [] per render would change on every render.
const NO_RAIL_KEYS = [];
// The two choices of a page's own city dialog.
const AREA_KEYS = ["has_delivery", "pickup_points"];

/**
 * `beforeGroups` waits for as long as it takes: unlike the numbers, there is
 * no full set to fall back on, and a failed list ends the wait too. Once seen
 * in this opening, it does not go back to waiting.
 * @param {boolean} open @param {boolean} hold
 */
function useGroupsWait(open, hold) {
  const [seen, setSeen] = useState(false);
  if (open && !hold && !seen) setSeen(true);
  if (!open && seen) setSeen(false);
  return hold && !seen;
}

/**
 * The desktop panel's height, by the room under it.
 * @param {boolean} open
 * @param {import("react").RefObject<HTMLDivElement | null>} panelRef
 * @param {import("react").RefObject<HTMLDivElement | null>} bodyRef
 */
function usePanelFit(open, panelRef, bodyRef) {
  // MEH-4237: the desktop panel's class cap (600px, or the viewport less
  // 220px) assumes the trigger sits near the top. On /map it sits lower, and a
  // full sheet ran 10px past the window's bottom edge. Cap it by where it
  // actually starts — the same viewport measure as ui/Popover.jsx.
  // REUSES: frontend/components/ui/Popover.jsx:138 — measure, then clamp.
  useLayoutEffect(() => {
    if (!open || !window.matchMedia(DESKTOP_QUERY).matches) return undefined;
    /** @param {string} name a length in px kept on <html> */
    const rootPx = (name) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;
    // An unanswered cookie banner stands over the panel's buttons.
    const roomBelow = () => window.innerHeight - rootPx("--cookie-banner-h")
      - (panelRef.current?.getBoundingClientRect().top ?? 0) - PANEL_BOTTOM_GAP;
    const fit = () => {
      const el = panelRef.current;
      if (el) el.style.maxHeight = `${Math.max(PANEL_MIN_HEIGHT, Math.min(PANEL_MAX_HEIGHT, roomBelow()))}px`;
    };
    fit();
    // A bar in the middle of the screen leaves the panel half its height. The
    // bar sticks under the header, so the page moves up by what is missing and
    // the panel opens whole (as Airbnb's home does); it never moves further.
    const el = panelRef.current;
    const body = bodyRef.current;
    if (el && body && el.closest("[data-top-bar]")) {
      const hidden = body.scrollHeight - body.clientHeight;
      const whole = Math.min(PANEL_MAX_HEIGHT, el.offsetHeight + hidden);
      const missing = Math.min(whole - roomBelow(), el.getBoundingClientRect().top - rootPx("--chrome-top") - PANEL_BAR_HEIGHT);
      if (missing > 0) window.scrollBy({ top: missing, behavior: scrollBehavior() });
    }
    window.addEventListener("resize", fit);
    window.addEventListener("scroll", fit, { passive: true });
    return () => {
      window.removeEventListener("resize", fit);
      window.removeEventListener("scroll", fit);
    };
  }, [open, panelRef, bodyRef]);
}

export default function FilterSheet({
  open,
  onClose,
  chipState,
  onToggleChip,
  resultCount,
  // What the count counts: the lists of offers name their own noun (MEH-3080).
  resultKind = "businesses",
  onClearAll,
  beforeGroups = /** @type {import("react").ReactNode} */ (null),
  // The choices in `beforeGroups` are not known yet: the open panel waits for
  // them, as it waits for `optionCounts` (MEH-4239; /events, /experiences).
  holdBeforeGroups = false,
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
  // The page's date choice (OrderDateRow), the first thing under «מתי?».
  whenExtra = /** @type {import("react").ReactNode} */ (null),
  // The city of home's place panel, under its delivery option.
  serviceExtra = /** @type {import("react").ReactNode} */ (null),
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
  // MEH-4239: what each choice leaves (lib/use-facet-counts.js), or null.
  optionCounts = null,
  // Whether `optionCounts` answer the list the page shows now (useFacetCounts).
  optionCountsSettled = true,
}) {
  const t = useTranslations();
  const withBadgeCopy = useBadgeCopy();
  // MEH-2748: registry chips carry no words; attach label/subtext from messages.
  const withChipCopy = useChipCopy();
  const panelRef = useRef(null);
  const bodyRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const dragHandle = useDragToClose({ panelRef, onClose });

  const focusables = () => {
    const all = tabStops(panelRef.current);
    // MEH-3271: the ✕ is phone-only (lg:hidden). On desktop it is
    // display:none, so as the first focusable it swallowed the initial focus
    // and broke the Tab trap's first stop. Found by the fresh reviewer.
    const desktop = typeof window !== "undefined" && window.matchMedia?.(DESKTOP_QUERY).matches;
    return desktop ? all.filter((el) => !el.hasAttribute("data-phone-only")) : all;
  };

  // FOLDED_GROUPS the visitor opened or closed; one not here follows its choices.
  const [folds, setFolds] = useState(() => /** @type {Record<string, boolean>} */ ({}));
  // `gate: "facet"` choices a number once brought in, or that were on. They stay
  // when the numbers go (a search in the map's own area, a failed ask).
  const [seen, setSeen] = useState(() => /** @type {Set<string>} */ (new Set()));
  const choices = useHoldChoices(Boolean(open), optionCountsSettled);
  const groupsWait = useGroupsWait(open, holdBeforeGroups);
  const holdChoices = choices === "hold" || groupsWait;
  // This opening began by waiting: the panel keeps the height it opened with.
  const [held, setHeld] = useState(false);
  if (holdChoices && !held) setHeld(true);
  if (!open && held) setHeld(false);
  // Gave up waiting: every choice, and no late numbers that would drop some.
  const shownCounts = choices === "gave-up" ? null : optionCounts;
  // Held at open, focus waits on the panel; the first choice takes it after.
  // preventScroll on both: the desktop panel can end below the window, and
  // focusing it moved the page under the visitor (36px at 1280x500).
  useEffect(() => {
    if (!holdChoices && document.activeElement === panelRef.current) focusables()[0]?.focus({ preventScroll: true });
  }, [holdChoices]);

  // REUSES: frontend/components/AccountSheet.jsx:40-68 — modal a11y, split in
  // two effects (PR #1565 review): focus capture/restore keys on [open] ONLY,
  // so a caller re-render that recreates onClose (chipState changes on every
  // toggle) can't tear this down and yank focus back to the first chip
  // mid-interaction.
  useEffect(() => {
    if (!open) return;
    const opener = currentOpener();
    // Choices held at open (useHoldChoices): the panel itself, until they come.
    if (panelRef.current?.querySelector('[aria-busy="true"]')) panelRef.current.focus({ preventScroll: true });
    else focusables()[0]?.focus();
    return () => {
      returnFocus(opener);
    };
  }, [open]);

  // Heard from the first moment: this sheet loads on demand, so its passive
  // effects run after it is on screen, and an Escape in between was lost.
  useDialogEscape(Boolean(open), onClose);
  // Tab is trapped inside the panel.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Tab") keepTabInside(e, panelRef.current, focusables());
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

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
  // The phone's Back closes it through its own history entry (useBackCloses
  // above, Sapir 22/12), and the dismissal is committed before the router
  // caches this page: otherwise Forward can bring back the still-open sheet
  // from the hidden tree.
  const closeOnBack = useCallback(() => flushSync(() => onClose()), [onClose]);
  useBackCloses(open, closeOnBack);

  // The Back listener can miss its popstate: the router may hide the page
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

  usePanelFit(open, panelRef, bodyRef);

  const news = chips.filter(({ key }) => FILTER_AXES[key]?.gate === "facet" && !seen.has(key) && (chipState[key] || facetCountFor(shownCounts, key)));
  if (news.length > 0) setSeen(new Set([...seen, ...news.map(({ key }) => key)]));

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
  // The search bar that holds «סינון» (Header, or HomeHero on home) keeps a spot
  // for the panel under its end edge, on every list page.
  const barAnchor = isDesktop ? document.getElementById(DISCOVERY_FILTER_ANCHOR_ID) : null;
  const edge = barAnchor ? "end" : align;

  const phoneHasAreaPicker = separatePhoneFulfillment && window.matchMedia(`(max-width: ${phoneBelow - 1}px)`).matches;
  const ownsNoArea = phoneHasAreaPicker || areaPickerOutside;

  /** @param {string} key a choice the page offers beside this panel */
  const shownOutside = (key) => (ownsNoArea && AREA_KEYS.includes(key)) || (phoneHasAreaPicker && railKeys.includes(key));

  // Every choice in the panel is the same row (MEH-3080, 22/12), with an ⓘ
  // after its words when it carries an explaining line.
  const renderOption = (chip, { note = null, describedBy = undefined, inset = false } = {}) => (
    <FilterOption key={chip.key} label={chip.label} {...countProps(chip.key)} inset={inset} active={!!chipState[chip.key]}
      onToggle={() => {
        // The topic stays open under the finger when its last choice goes off.
        if (FOLDED_GROUPS.includes(chip.group)) setFolds((before) => ({ ...before, [chip.group]: true }));
        onToggleChip(chip.key);
      }} testId={`chip-${chip.key}`}
      note={note} noteId={`chip-subtext-${chip.key}`} noteLabel={t("filters.sheet.info_aria", { label: chip.label })}
      describedBy={describedBy} />
  );

  // MEH-4239: how many businesses the choice leaves, when the server said.
  const countProps = (key) => {
    const count = facetCountFor(shownCounts, key);
    return count === null ? null : { count, countLabel: t("filters.sheet.option_count", { count }) };
  };
  // MEH-4239 (Sapir 22/12): a choice that would leave nothing is not offered.
  // A lit one stays, so it can be switched off; no number is not a 0.
  // `gate: "facet"`: a number brings it in first (`seen`, lib/filter-taxonomy.js).
  const leavesSome = (chip) => {
    if (chipState[chip.key]) return true;
    const count = facetCountFor(shownCounts, chip.key);
    return count === null && FILTER_AXES[chip.key]?.gate === "facet" ? seen.has(chip.key) : count !== 0;
  };
  const refinementsOf = (chip) => chips.filter((c) => FILTER_AXES[c.key]?.parent === chip.key && leavesSome(c));
  const renderRow = (chip) => {
    // MEH-4379: the refinements of a picked option («מהדרין ומעלה»
    // under «כשרות מאומתת»), only while it is on.
    const children = chipState[chip.key] ? refinementsOf(chip).map(withChipCopy) : [];
    return (
      <Fragment key={chip.key}>
        {renderOption(chip, { note: chipSubtext(chip, withBadgeCopy), describedBy: GROUP_NOTE_ID[chip.group] })}
        {children.length > 0 && (
          <div role="group" aria-label={chip.label} data-testid={`chip-children-${chip.key}`} className="divide-y divide-border">
            {children.map((c) => renderOption(c, { inset: true }))}
          </div>
        )}
      </Fragment>
    );
  };

  const overlay = (
    <div>
      {/* Backdrop — dimmed scrim on mobile, invisible click-away layer on
          desktop (the anchored panel needs outside-click close, not dimming).
          Its height is named from lg up: the panel sits in the header, a size
          container, and an older Safari measures fixed children from the
          container's box (WebKit bug 277122), so inset-0 was the bar alone. */}
      <Pressable
        type="button"
        aria-label={t("filters.sheet.close_aria")}
        onClick={onClose}
        className="fixed inset-0 z-filter-sheet bg-black/40 enter-scrim lg:bottom-auto lg:h-dvh lg:bg-transparent"
      />
      <div
        ref={panelRef}
        id="filter-sheet-panel"
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="filter-sheet-title"
        // The title and the buttons stand still and only the choices between them
        // scroll, so the scrollbar runs beside the choices and never beside the
        // buttons (Sapir 26/12). The safe-area inset is paid by the footer.
        className={`vv-pin enter-sheet lg:enter-popover fixed inset-x-0 bottom-0 z-filter-sheet rounded-t-xl border-t border-border bg-background p-4 pb-0 max-h-[80dvh] flex flex-col overflow-hidden lg:absolute lg:inset-x-auto lg:bottom-auto lg:top-full ${edge === "start" ? "lg:start-0 lg:origin-top-right" : "lg:end-0 lg:origin-top-left"} lg:mt-2 lg:w-96 lg:rounded-xl lg:border lg:shadow-lg lg:max-h-[min(720px,calc(100svh-220px))]`}
      >
        {/* Drag handle — mobile-only close affordance (MapBottomSheet 44×5 chrome).
            MEH-4467: the sheet follows the finger. The negative margin with the
            same padding gives the finger the whole top strip without moving the
            line; touch-none keeps the browser from scrolling instead. */}
        <div
          className="flex shrink-0 justify-center -mx-4 -mt-4 pt-4 pb-2 cursor-grab touch-none lg:hidden"
          data-testid="filter-sheet-handle"
          {...dragHandle}
          aria-hidden="true"
        >
          <div className="w-11 h-[5px] rounded-full bg-[#D4C5A9]" />
        </div>

        {/* MEH-3271 (Sapir 18/11): a visible close on the phone sheet — the
            drag handle and the scrim are not discoverable, and WCAG 2.2 2.5.7
            wants a non-drag way out. On the title's line, the drawn X on the edge of
            the boxes under it (ui/WindowHead.jsx does the same); the title reserves
            pe-11 for it. */}
        <Pressable
          type="button"
          onClick={onClose}
          aria-label={t("filters.sheet.close_aria")}
          data-testid="filter-sheet-close"
          data-phone-only
          className="absolute top-[19px] end-1 w-11 h-11 rounded-full flex items-center justify-center text-text hover:bg-green-50 transition-colors lg:hidden"
        >
          <X size={20} weight="regular" aria-hidden="true" />
        </Pressable>

        <Heading level={2} size={3} id="filter-sheet-title" className="m-0 shrink-0 pe-11 pb-1 lg:pe-0">
          {leading
            ? <><span className="lg:hidden">{t("filters.sheet.title_with_sort")}</span><span className="hidden lg:inline">{t("filters.sheet.title")}</span></>
            : title ?? t("filters.sheet.title")}
        </Heading>

        <div ref={bodyRef} data-testid="filter-sheet-body" className="-mx-4 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3">
        {leading}
        {/* A phone panel that opened waiting keeps one height until it closes: it
            hangs from the bottom, so growing or shrinking when the choices come
            moved all of it (CLS 0.18 on /map). Most lists fill it anyway. */}
        <div className={held ? "max-lg:min-h-[64dvh]" : undefined} data-testid="filter-sheet-choices">
        {!phoneHasAreaPicker && !groupsWait && beforeGroups}

        {holdChoices ? (
          // 26/12: the choices wait for their numbers, so the panel does not
          // show choices that leave nothing and then take them away. Room is
          // kept for them; no placeholder, which would only flash, since the
          // numbers are mostly asked before the panel opens.
          <div aria-busy="true" data-testid="filter-sheet-choices-pending" className="min-h-48" />
        ) : GROUP_ORDER.map((group) => {
          const groupChips = chipsForGroup(group, chips)
            .filter(chip => !shownOutside(chip.key))
            .filter(leavesSome)
            .map(withChipCopy);
          // MEH-1862 (5-state rule, 0 items): a group with no chips renders
          // NOTHING — not a bare heading. This is reachable, not defensive
          // padding: /producers has no grass_fed, and its diet axes are
          // runtime-gated (DIET_CHIP_MIN, MEH-1934), so a group can empty out
          // on real data. On /map every group is populated, so this branch
          // never fires there and that surface is unchanged.
          const extra = group === "when" ? whenExtra : null;
          if (!groupChips.length && !extra && !(group === "service" && serviceExtra)) return null;
          // MEH-1508 chunk 3ב-2: the diet group splits on the contract scope —
          // the any-product pills sit under the group scope line, the
          // business-scope 100% pills after it (see the diet block below).
          const dietAnyProduct =
            group === "diet" ? groupChips.filter((chip) => chip.scope === "any-product") : [];
          const rest = groupChips.filter((chip) => !dietAnyProduct.includes(chip));
          // The less common allergens wait behind «עוד אלרגיות», unless they are all there is.
          const common = group === "allergens" ? rest.filter((chip) => COMMON_ALLERGEN_KEYS.includes(chip.key)) : rest;
          const shownRest = common.length > 0 ? common : rest;
          const more = rest.filter((chip) => !shownRest.includes(chip));
          const on = groupChips.filter((chip) => chipState[chip.key]).length;
          return (
          <FilterSheetSection
            key={group}
            title={t(`filters.sheet.group_${group}`)}
            info={group === "supervisor" ? {
              id: "filter-supervisor-note",
              label: t("filters.sheet.info_aria", { label: t("filters.sheet.group_supervisor") }),
              note: <SupervisorFilterNote />,
              shown: on > 0,
            } : dietAnyProduct.length > 0 ? {
              // MEH-2169 / MEH-1508: said once, for the any-product choices.
              id: "filter-diet-scope",
              label: t("filters.sheet.info_aria", { label: t("filters.sheet.group_diet") }),
              note: <p className="m-0 text-xs text-fg-muted">{t("filters.sheet.diet_scope")}</p>,
              shown: false,
            } : null}
            fold={FOLDED_GROUPS.includes(group) ? {
              open: folds[group] ?? on > 0,
              onToggle: () => setFolds((before) => ({ ...before, [group]: !(before[group] ?? on > 0) })),
              count: on,
              testId: `filter-fold-${group}`,
            } : null}
          >
            {/* Said before the choice, not behind an ⓘ: it is about safety. */}
            {group === "allergens" && <AllergenNote id="filter-allergens-note" />}
            {/* A business-scope diet choice (none ships today, MEH-2677) carries its own line. */}
            {dietAnyProduct.length > 0 && <FilterOptionList data-testid="filter-diet-any-list">
              {dietAnyProduct.map((chip) => renderOption(chip, { describedBy: "filter-diet-scope" }))}
            </FilterOptionList>}
            {(rest.length > 0 || extra) && <FilterOptionList data-testid={`filter-group-${group}`}>
              {extra}
              {shownRest.map(renderRow)}
            </FilterOptionList>}
            {more.length > 0 && <MoreAllergens testId="filter-more-allergens" picked={more.filter((chip) => chipState[chip.key]).length}>
              <FilterOptionList data-testid="filter-group-allergens-more">{more.map(renderRow)}</FilterOptionList>
            </MoreAllergens>}
            {group === "service" && serviceExtra}
          </FilterSheetSection>
          );
        })}
        </div>

        </div>

        {/* Apply = close (state is shared + already applied live); count is the
            live client-side visibleProducers.length passed by the caller.
            Zero state keeps apply enabled — the clear link sits beside it.
            Outside the scrolling body, so it is always on screen (MEH-1945 had
            it sticky inside). */}
        <div
          // MEH-1945: the guards for this footer (the vitest tripwires and
          // qa-meh1945-sticky-apply.mjs [deleted probe, docs/media-archive.md]) used to reach it as the panel's
          // lastElementChild. That is a POSITIONAL handle: append anything
          // after this div and both silently start asserting about a different
          // element — still green, no longer measuring the footer. Anchored to
          // identity instead, per docs/E2E-LOCATORS.md. Raised by the CI
          // adversarial reviewer on PR #2695.
          data-testid="filter-sheet-apply-footer"
          className="-mx-4 flex shrink-0 items-center gap-3 border-t border-border bg-background px-4 pt-2 pb-[calc(env(safe-area-inset-bottom)+8px)] lg:py-3"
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
              {resultCount == null ? t("filters.sheet.apply_no_count") : t(APPLY_KEY[resultKind], { count: resultCount })}
            </span>
          </Button>
          <Pressable
            type="button"
            onClick={(ownsNoArea && onClearAllPhone) || onClearAll}
            className="min-h-touch lg:min-h-[36px] text-primary text-sm lg:text-sm font-medium hover:opacity-80 transition"
          >
            {clearLabel ?? t("filters.sheet.clear")}
          </Pressable>
        </div>
      </div>
    </div>
  );

  if (!isDesktop) return createPortal(overlay, document.body);
  return barAnchor ? createPortal(overlay, barAnchor) : overlay;
}
