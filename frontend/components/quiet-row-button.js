import { surfaceLook } from "@/components/ui/surface-look";
// @ts-check
/**
 * MEH-4467: the two looks in the order page's business card (Sapir 25/12, 30/12).
 * QUIET_ROW_CTA: the contact button, white, framed and full width. It is what a
 * buyer needs first, but the page has a filled main button of its own.
 * LIST_ROW: every other action under it, a row with an icon and words, the same
 * as ui/DisclosureRow's `row` look. The card draws the lines between rows.
 */
export const QUIET_ROW_CTA =
  `${surfaceLook("white", "picture")} flex w-full items-center justify-center gap-2 text-center min-h-12 px-4 py-2 font-semibold transition focus-visible:ring-2 focus-visible:ring-primary text-text hover:bg-green-50`;
export const LIST_ROW =
  "flex w-full items-center gap-3 min-h-12 py-2 text-start text-base font-medium text-text transition hover:text-primary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
