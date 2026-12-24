// @ts-check
/**
 * Module:   lib/kashrut-lapsed
 * Purpose:  Does the owner's own page still list kashrut badges whose
 *           certificate has lapsed, so that customers no longer see them?
 * Does NOT: read a date. The server says whether the certificate is current
 *           (backend services/kashrut_status.py, `has_current_kashrut`).
 * Related:  dashboard/edit/cards/KashrutCard.jsx, dashboard/edit/page.js,
 *           lib/about-field-hints.js
 * History:  MEH-2572 (creation)
 */

/**
 * A missing answer (an older server) or a badge nobody verified is not a
 * lapse: the owner is never told her certificate is out of date on a guess.
 * @param {{ kashrut_badges?: string[] | null, kashrut_verified_at?: string | null, has_current_kashrut?: boolean } | null | undefined} profile
 */
export function kashrutLapsed(profile) {
  return (
    (profile?.kashrut_badges || []).length > 0 &&
    !!profile?.kashrut_verified_at &&
    profile.has_current_kashrut === false
  );
}

/**
 * The badge customers see now.
 * @param {{ kashrut_badges?: string[] | null, kashrut_verified_at?: string | null, has_current_kashrut?: boolean } | null | undefined} profile
 */
export function hasLiveKashrutBadge(profile) {
  return (profile?.kashrut_badges || []).length > 0 && !kashrutLapsed(profile);
}
