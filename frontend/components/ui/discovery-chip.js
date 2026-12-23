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

/** The «סינון» trigger on every discovery page. */
export const FILTER_TRIGGER_CLASS = `${DISCOVERY_CHIP} ${DISCOVERY_CHIP_IDLE}`;
