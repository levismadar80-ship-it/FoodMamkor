// @ts-check
/**
 * Module:   business-text-limits
 * Purpose:  One home for the length and count caps of a business page that
 *           both the owner's dashboard and the admin form show, so the two
 *           screens can never offer different limits again (MEH-4229).
 * Does NOT: enforce anything. The server does (backend/app/limits.py
 *           MAX_GALLERY_IMAGES; the sanitize caps in backend/app/schemas/
 *           producer.py). scripts/checks/length-cap-sync-guard.sh holds each
 *           number against its server cap.
 * History:  MEH-1393 (the guard); MEH-4014 (description 150 → 750);
 *           MEH-4229 (creation: owner, admin and registration share these).
 */

/** Full description. Google Business Profile's cap (MEH-4014); server 2000. */
export const DESC_MAX = 750;

/** One-line description on the business card. Server 200, registration 160. */
export const TAGLINE_MAX = 160;

/** Gallery photos, owner and admin alike. Equals MAX_GALLERY_IMAGES. */
export const GALLERY_MAX = 20;
