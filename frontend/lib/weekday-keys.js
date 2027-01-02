// @ts-check
/**
 * Module:   weekday-keys
 * Purpose:  The seven days as messages/*.json key their names, Sunday first:
 *           index 0 is Sunday here, in WEEKDAYS and in DELIVERY_DAYS
 *           (lib/server-lists.js).
 * Does NOT: name a day; each screen's own message namespace does.
 * History:  MEH-4467 (creation: the list was typed in seven files)
 */

export const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
