// @ts-check
// One look for every chip in a discovery bar: «סינון», the category and
// service chips, the city chip (MEH-3080). Lives under components/ so
// Tailwind's content scan (tailwind.config.js) sees the class names.

/** Shape shared by every discovery chip: size, radius, type. */
export const DISCOVERY_CHIP =
  "inline-flex items-center gap-1.5 whitespace-nowrap px-4 min-h-11 py-2.5 rounded-md text-sm font-medium border transition";

/** Colours of a chip that is not selected. */
export const DISCOVERY_CHIP_IDLE =
  "bg-surface text-text border-border hover:border-primary hover:text-primary";

/** The «סינון» trigger on every discovery page. */
export const FILTER_TRIGGER_CLASS = `${DISCOVERY_CHIP} ${DISCOVERY_CHIP_IDLE}`;
