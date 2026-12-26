// @ts-check
// One look for every chip in a discovery bar: «סינון», the category and
// service chips, the city chip (MEH-3080). Lives under components/ so
// Tailwind's content scan (tailwind.config.js) sees the class names.

/** Shape shared by every discovery chip: a 38px pill (Sapir's choice, 22/12/2026)
 * that is still 44px to tap: ::after reaches 3px above and below its border. A
 * scrolling row gives it those 3px of padding, or the overflow cuts them off. */
export const DISCOVERY_CHIP =
  "relative inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 min-h-[38px] py-1.5 after:absolute after:inset-x-0 after:-inset-y-1 after:content-[''] rounded-full text-sm font-medium border transition";

/** Colours of a chip that is not selected. */
export const DISCOVERY_CHIP_IDLE =
  "bg-surface text-text border-border hover:border-primary hover:text-primary";

/** Colours of a selected chip: one green on every page and in the panel
 * (FilterOption), whatever the category. */
export const DISCOVERY_CHIP_SELECTED = "bg-primary text-white border-primary";

/** The picture on a chip that has no tint of its own (kinds of event, kinds of
 * bag): green, and white on a picked chip, like the words beside it. */
export const DISCOVERY_CHIP_ICON = "[[aria-pressed=false]_&]:text-primary";

/** The «סינון» trigger on every discovery page. */
export const FILTER_TRIGGER_CLASS = `${DISCOVERY_CHIP} ${DISCOVERY_CHIP_IDLE}`;

/** A row of discovery controls that stays under the header while the list
 * scrolls, at every width. One string with no width in it on purpose: each page
 * had its own copy, gated to the phone or the tablet, and on a computer the
 * categories scrolled away (Sapir 26/12). An open filter panel lifts its bar over the
 * header, so a click there closes the panel. Goes with data-top-bar="always".
 * Guard: e2e/flows/99-controls-stay-while-scrolling.spec.ts */
export const DISCOVERY_PINNED =
  "sticky top-[var(--chrome-top,82px)] z-30 bg-background has-[#filter-sheet-panel]:z-filter-sheet";

/** The same from md up, for a bar whose phone controls are in the site header
 * (DiscoveryBar.jsx). */
export const DISCOVERY_PINNED_MD =
  "md:sticky md:top-[var(--chrome-top,82px)] md:z-30 md:bg-background md:has-[#filter-sheet-panel]:z-filter-sheet";

/** The same below md, for the row of kinds (events, group buys, bags). It is a
 * literal of its own because Tailwind reads class names from the source. */
export const DISCOVERY_PINNED_PHONE =
  "max-md:sticky max-md:top-[var(--chrome-top,82px)] max-md:z-30 max-md:bg-background max-md:py-1";

/** A two-way switch at the end of a discovery bar («רשימה / לוח שנה»): one box
 * as low as the chips beside it from md up. On a phone, where it stands beside
 * the page tabs, each half is 44px. The frame does not clip (no overflow-hidden): ::after reaches past it. */
export const DISCOVERY_SWITCH = "inline-flex shrink-0 rounded-full border border-border bg-surface-card";

/** One half of the switch: 36px inside the frame's two 1px borders is the
 * chips' 38px, and ::after keeps 44px to tap. */
export const DISCOVERY_SWITCH_TAB =
  "relative inline-flex items-center justify-center gap-1.5 min-w-11 px-3 py-2 min-h-touch text-sm font-medium transition first:rounded-s-full last:rounded-e-full md:px-4 md:py-1.5 md:min-h-[36px] md:after:absolute md:after:inset-x-0 md:after:-inset-y-1 md:after:content-['']";
