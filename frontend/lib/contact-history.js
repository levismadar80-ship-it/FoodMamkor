// @ts-check
/**
 * Module:   contact-history
 * Purpose:  Remember, in this browser only, which businesses the visitor
 *           contacted and when, so the home page can ask «איך היה אצל X?»
 *           2–14 days later (MEH-4092).
 * Touches:  localStorage keys `contact_history` ([{id, at}], newest first,
 *           capped) and `review_nudge_done` ([id], capped). Nothing leaves the
 *           browser.
 * Does NOT: unlock the review form — that is `contacted_<id>` /
 *           `wa_clicked_<id>` in lib/contact-tracking.js (MEH-2999), which
 *           calls recordContact() here. Does not fetch the business; the card
 *           (app/[locale]/home/HomeReviewNudge.jsx) does.
 * Related:  lib/recently-viewed.js (same storage pattern, MEH-11).
 * History:  MEH-4092 (creation).
 */

export const HISTORY_KEY = "contact_history";
const DONE_KEY = "review_nudge_done";
export const MAX_HISTORY = 5;
const MAX_DONE = 30;
export const NUDGE_MIN_DAYS = 2;
export const NUDGE_MAX_DAYS = 14;
const DAY_MS = 86_400_000; // 24 h

/**
 * @param {string} key
 * @returns {any[]}
 */
function readStoredList(key) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- read after mount by a card at the bottom of home; it reserves no space above the fold (MEH-4092)
    const raw = globalThis.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    // unreadable or garbled history: no contacts shown, the next contact starts it again
    return [];
  }
}

/**
 * @param {string} key
 * @param {any[]} list
 */
function writeStoredList(key, list) {
  try {
    globalThis.localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // private mode / quota — the nudge is a nice-to-have
  }
}

/**
 * Note that this browser contacted a business now. A repeat contact within
 * NUDGE_MAX_DAYS keeps the first time.
 * @param {string|number} producerId
 * @param {number} [now]
 */
export function recordContact(producerId, now = Date.now()) {
  if (producerId === null || producerId === undefined || producerId === "") return;
  const id = String(producerId);
  const list = readStoredList(HISTORY_KEY);
  // A repeat inside the window keeps the FIRST contact time and its place:
  // ReviewsSection re-sends the click when the form opens (MEH-2999), and
  // restamping would push a 5-day-old contact back to day 0 (MEH-4092 review).
  const known = list.find((entry) => entry && entry.id === id);
  if (known && typeof known.at === "number" && now - known.at <= NUDGE_MAX_DAYS * DAY_MS) return;
  const rest = list.filter((entry) => entry && entry.id !== id);
  writeStoredList(HISTORY_KEY, [{ id, at: now }, ...rest].slice(0, MAX_HISTORY));
}

/**
 * The business to ask about now: the newest contact made between
 * NUDGE_MIN_DAYS and NUDGE_MAX_DAYS ago that was not dismissed. Null when none.
 * @param {number} [now]
 * @param {string[]} [skip] businesses not to ask about now
 * @returns {string|null}
 */
export function pickReviewNudge(now = Date.now(), skip = []) {
  const done = new Set([...readStoredList(DONE_KEY), ...skip].map(String));
  const hit = readStoredList(HISTORY_KEY).find((entry) => {
    if (!entry || typeof entry.at !== "number" || done.has(String(entry.id))) return false;
    const age = now - entry.at;
    return age >= NUDGE_MIN_DAYS * DAY_MS && age <= NUDGE_MAX_DAYS * DAY_MS;
  });
  return hit ? String(hit.id) : null;
}

/**
 * Never ask about this business again (after «לא עכשיו» or «כתבו ביקורת»).
 * @param {string|number} producerId
 */
export function dismissReviewNudge(producerId) {
  if (producerId === null || producerId === undefined) return;
  const id = String(producerId);
  const rest = readStoredList(DONE_KEY).filter((done) => String(done) !== id);
  writeStoredList(DONE_KEY, [id, ...rest].slice(0, MAX_DONE));
}
