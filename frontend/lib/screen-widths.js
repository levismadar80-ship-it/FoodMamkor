// @ts-check
/**
 * Module:   screen-widths
 * Purpose:  From which width the screen is a tablet, a computer, a wide one, for
 *           code that has to ask. The same numbers as the classes `sm:` `md:`
 *           `lg:` `xl:` (Tailwind's own; tailwind.config.js sets no others), so
 *           a script and a class never disagree on one pixel in between.
 * Does NOT: watch the screen (useMediaQuery in lib/use-client-store.js does).
 *           What a class can do, a class should.
 * Related:  __tests__/DesignRuleOwners.test.js (a width written by hand is red)
 * History:  MEH-4821 (creation: 21 places, two of them off by one pixel).
 */
export const SCREEN = { sm: 640, md: 768, lg: 1024, xl: 1280 };

/** @param {keyof typeof SCREEN | number} width a media query: this wide or more */
export const wideFrom = (width) => `(min-width: ${typeof width === "number" ? width : SCREEN[width]}px)`;
/** @param {keyof typeof SCREEN | number} width a media query: narrower than this, with no gap under a zoomed page */
export const narrowerThan = (width) => `(max-width: ${(typeof width === "number" ? width : SCREEN[width]) - 0.02}px)`;
