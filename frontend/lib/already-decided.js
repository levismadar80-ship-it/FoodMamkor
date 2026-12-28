// @ts-check
/**
 * Module:   already-decided
 * Purpose:  Recognises the 409 of an admin decision that was made on an old
 *           list: another admin decided first (MEH-4467).
 */

const CODES = new Set(["admin_business_status_changed", "admin_item_status_changed"]);

/**
 * MEH-4467: the 409 of a decision made on an old list: another admin decided
 * first and nothing was done. The message says «הרשימה עודכנה», so the screen
 * that gets it loads its list again.
 * @param {any} err an axios error
 */
export const alreadyDecided = (err) => CODES.has(err?.response?.data?.detail?.code);
