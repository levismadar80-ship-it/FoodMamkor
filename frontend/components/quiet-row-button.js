// @ts-check
/**
 * MEH-4467 (Sapir 25/12): the order page's row of full-width white buttons,
 * one look for the contact button and «קבלת עדכונים» under it. That page has a
 * main button of its own, so no channel is filled there; only the icon is
 * coloured.
 */
export const QUIET_ROW_SHAPE =
  "flex w-full items-center justify-center gap-2 text-center min-h-12 px-4 py-2 rounded-xl border font-semibold transition focus-visible:ring-2 focus-visible:ring-primary";
export const QUIET_ROW_CTA = `${QUIET_ROW_SHAPE} bg-surface text-text border-border hover:bg-green-50`;
