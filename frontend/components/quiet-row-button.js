// @ts-check
/**
 * MEH-4467 (Sapir 25/12, 30/12): one row of the list in the order page's
 * business card: an icon, words, and for a row that opens, an arrow at the end.
 * The contact button, «יש בעיה בהזמנה?», «פרטי המוכר» and «קבלת עדכונים» all wear
 * it, so the card reads as one list and not as a button beside loose lines.
 * The card draws the line between rows; only the icon is coloured.
 */
export const QUIET_ROW_CTA =
  "flex w-full items-center gap-3 min-h-12 py-2 text-start text-base font-medium text-text transition hover:text-primary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
