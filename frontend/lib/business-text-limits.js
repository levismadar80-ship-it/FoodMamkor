// @ts-check
/**
 * Module:   business-text-limits
 * Purpose:  Names for the business-page caps that the owner's dashboard, the
 *           admin form and registration all show, so the screens can never
 *           offer different limits again (MEH-4229).
 * Does NOT: hold a number. Each value is read from lib/server-constants.json,
 *           generated from backend/app/limits.py by scripts/shared_constants.py.
 *           Change a cap there, then run the script.
 * History:  MEH-1393 (the length guard); MEH-4014 (description 150 → 750);
 *           MEH-4229 (creation); MEH-3531 (OWNER_BIO_MAX, was a copy in two forms).
 */
import SHARED from "@/lib/server-constants.json";

/** Full description (limits.py BUSINESS_DESCRIPTION_MAX). */
export const DESC_MAX = SHARED.business_description_max;

/** One-line description on the business card (BUSINESS_TAGLINE_MAX). */
export const TAGLINE_MAX = SHARED.business_tagline_max;

/** «מאחורי העסק», owner and admin alike (limits.py OWNER_BIO_MAX). */
export const OWNER_BIO_MAX = SHARED.owner_bio_max;

/** Gallery photos, owner and admin alike (MAX_GALLERY_IMAGES). */
export const GALLERY_MAX = SHARED.max_gallery_images;
