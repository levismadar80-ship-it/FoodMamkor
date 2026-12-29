// @ts-check
/**
 * Module:   ui/suggest-look
 * Purpose:  The list a text field opens while typing: one box, one row, one
 *           colour for the row the keys stand on.
 * Used by:  CitySearch, CitiesAutocomplete, AddressSearch.
 * Does NOT: place the list (absolute, z, max height stay with the field), or
 *           draw the site's one search (HeroSearch: full-width rows on a phone).
 * History:  MEH-4467 (28/12/2026)
 */

/** The white box around the rows. */
export const SUGGEST_BOX = "bg-surface border border-border rounded-md shadow-lg overflow-auto";

/** @param {boolean} active the row the arrow keys stand on */
export function suggestRow(active) {
  return `flex min-h-touch flex-col justify-center px-3 py-2 text-sm cursor-pointer md:min-h-8 ${active ? "bg-green-50 text-primary" : "text-text hover:bg-green-50/50"}`;
}
