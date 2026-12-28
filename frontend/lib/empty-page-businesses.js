// @ts-check
/**
 * Module:   empty-page-businesses
 * Purpose:  Which businesses an empty hub page offers instead of nothing: the
 *           read for each reason a visitor came, and who qualifies.
 * Touches:  nothing; pure data and helpers, used on the server and the client.
 * Does NOT: fetch or draw (components/EmptyPageBusinesses.jsx does).
 * Related:  app/[locale]/group-buys/page.js, app/[locale]/(whats-on)/layout.js
 *           (the server reads), lib/recently-viewed.js.
 * History:  MEH-3080 follow-up, Sapir 23/12/2026 («לבנות בכל העמודים»).
 */
import { z } from "zod";
import { isOnVacation, isOpeningSoon } from "@/lib/availability";

/** Fewer than three cards read as an ad for them, not as a choice (as on home). */
export const EMPTY_PAGE_MIN = 3;

/** An events list this short is followed by places to visit. */
export const FEW_ROWS = 2;

// More than any page shows, so the ones on vacation can be left out.
const READ_LIMIT = 12;

/** order: takes orders on the site · season: in season now · visit: a shop you can walk into. */
export const EMPTY_PAGE_READS = {
  order: { site_orders: true, limit: READ_LIMIT },
  season: { in_season: true, limit: READ_LIMIT },
  visit: { on_site: true, limit: READ_LIMIT },
};

/** @typedef {keyof typeof EMPTY_PAGE_READS} EmptyPageKind */

/** The same read as a path, for the server. @param {EmptyPageKind} kind */
export function emptyPagePath(kind) {
  const query = Object.entries(EMPTY_PAGE_READS[kind]).map(([k, v]) => `${k}=${v}`);
  return `/producers?${query.join("&")}`;
}

// Only what a small card and the filter below read; zod drops the rest, so the
// server sends a few hundred bytes per business and not the whole record.
const StripBusinessSchema = z.object({
  id: z.union([z.string(), z.number()]),
  name: z.string(),
  slug: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  images: z.array(z.string()).nullish().transform((v) => (v ?? []).slice(0, 1)),
  availability_state: z.string().nullable().optional(),
  opening_date: z.string().nullable().optional(),
});

/** @typedef {z.infer<typeof StripBusinessSchema>} StripBusiness */

/**
 * The rows that parse; a broken one is dropped, not the whole row of cards.
 * @param {unknown} rows
 * @returns {StripBusiness[]}
 */
export function parseStripBusinesses(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    const parsed = StripBusinessSchema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });
}

/**
 * Who qualifies: open now (not on vacation, not «נפתח בקרוב») and not already
 * on the page. Fewer than EMPTY_PAGE_MIN → nobody.
 * @param {StripBusiness[]} rows
 * @param {{ today: string, exclude?: Array<string | number | null | undefined> }} options
 * @returns {StripBusiness[]}
 */
export function qualifyingBusinesses(rows, { today, exclude = [] }) {
  const shown = new Set(exclude.filter((id) => id != null).map(String));
  const open = rows.filter((p) => !shown.has(String(p.id)) && !isOnVacation(p) && !isOpeningSoon(p, today));
  return open.length < EMPTY_PAGE_MIN ? [] : open;
}
