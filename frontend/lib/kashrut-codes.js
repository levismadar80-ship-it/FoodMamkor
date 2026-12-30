// @ts-check
/**
 * Module:   lib/kashrut-codes
 * Purpose:  The kashrut codes this site can show, and the text key of each.
 * Does NOT: draw anything. It stands apart from KashrutBadgeStrip.jsx because
 *           every business card reads it, and importing it from there put the
 *           certificate viewer in the first load of every list (30/12/2026).
 * Related:  components/KashrutBadgeStrip.jsx, components/BadgeRow.jsx,
 *           lib/use-badge-code-label.js; __tests__/BadgeCodeRegistrySync.test.js
 *           holds it equal to the server's list.
 */

// Display-only metadata = none. Labels + tooltips resolve via
// t(`kashrut.badges.${key}.label`/`tooltip`). The `code` axis is the
// API contract from the backend. MEH-4352 removed `artisan-dairy` and MEH-4159
// `organic-kosher`; a stored unknown code is skipped by the filters below,
// never rendered.
export const CODE_TO_KEY = {
  rabanut: "rabanut",
  badatz: "badatz",
  chalak: "chalak",
  mehadrin: "mehadrin",
  shmitta: "shmitta",
  kilayim: "kilayim",
};
