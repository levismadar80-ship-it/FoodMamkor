// @ts-check
/**
 * Module:   handover-week-share
 * Purpose:  The text of «הימים הקרובים»: the next pickup and delivery date of
 *           each point and zone, with its order cutoff, for a business that
 *           takes orders on WhatsApp to send to her customers.
 * Touches:  nothing: a pure function of the options and the translators.
 * Does NOT: compute the dates (lib/handover-options.js does, the same dates
 *           as the page and the WhatsApp choice), or send anything
 *           (components/producer/HandoverWeekShareCard.jsx).
 * Related:  lib/weekly-menu-share.js (the same card for site orders).
 * History:  delivery days and pickup points, stage 1 (02/12/2026).
 */

import { isolate } from "@/lib/bidi"; // MEH-3978

/** @typedef {import("@/lib/handover-options").HandoverOption} HandoverOption */

/**
 * @param {(key: string, values?: Record<string, string>) => string} t days_share.message translator
 * @param {HandoverOption} o
 * @param {string} date
 */
function placeLine(t, o, date) {
  const values = { date, place: isolate(o.place) };
  if (o.kind === "pickup") return t(o.place ? "pickup" : "pickup_plain", values);
  if (o.placeKind === "zone") return t("delivery_zone", values);
  if (o.placeKind === "city") return t("delivery_city", values);
  return t("delivery", values);
}

/**
 * @param {{ options: HandoverOption[], name: string, url: string,
 *   t: (key: string, values?: Record<string, string>) => string,
 *   dateText: (next: { date: string, dayIndex: number }) => string,
 *   dayName: (dayIndex: number) => string,
 *   fallbackCutoff?: { dayIndex: number, close: string } | null }} args
 *   `fallbackCutoff`: the business order window's single cutoff, for a point
 *   or zone that states none of its own.
 * @returns {string | null} null when no option has a date
 */
export function handoverWeekText({ options, name, url, t, dateText, dayName, fallbackCutoff = null }) {
  const lines = options
    .filter((o) => o.next)
    .map((o) => {
      const line = placeLine(t, o, dateText(/** @type {any} */ (o.next)));
      const cut = o.cutoff || fallbackCutoff;
      return cut ? `${line} ${t("until", { day: dayName(cut.dayIndex), time: cut.close })}` : line;
    });
  if (lines.length === 0) return null;
  return [t("title", { name: isolate(name) }), ...lines.map((l) => `• ${l}`), "", t("reply"), t("link", { url })].join("\n");
}
