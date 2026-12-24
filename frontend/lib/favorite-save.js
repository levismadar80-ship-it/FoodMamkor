// @ts-check
"use client";
/**
 * Module:   favorite-save
 * Purpose:  The one place that saves and removes a favorite: a business, or an
 *           event / recipe / workshop («פריט שמור»). A heart fills at once,
 *           every other heart of the same thing follows, and all of them go
 *           back when the server refused. (The updates button waits for the
 *           server before it fills.)
 * Touches:  /users/me/favorites/* and /users/me/saved/* (through the API), and
 *           the two in-memory lists, favorites-cache and saved-cache.
 * Does NOT: decide what a guest's tap does, count, or show a message: each
 *           button keeps its own (a card's heart, the page's button and the
 *           updates button differ on purpose).
 * Related:  components/FavoriteButton.jsx, CardHeart.jsx, SaveButton.jsx,
 *           ProducerUpdatesButton.jsx, AlertPrefsPanel.jsx,
 *           lib/guest-favorites-merge.js, lib/watch-favorited.js ·
 *           scripts/checks/one-owner-per-job.json (job `favorite-toggle`)
 * History:  MEH-4467 (creation: five hand-made copies).
 */
import api from "@/lib/api";
import { setFavoritedLocal } from "@/lib/favorites-cache";
import { forgetGuestFavorites } from "@/lib/guest-favorites";
import { setSavedLocal } from "@/lib/saved-cache";

/** The bare call, for a caller that keeps the lists itself. @param {string | number} producerId */
export const postFavorite = (producerId) => api.post(`/users/me/favorites/${producerId}`);
/** @param {string | number} producerId */
export const deleteFavorite = (producerId) => api.delete(`/users/me/favorites/${producerId}`);

/** What the person hears about, for a business already saved. @param {string | number} producerId @param {Record<string, any>} prefs */
export const putFavoriteAlerts = (producerId, prefs) => api.put(`/users/me/favorites/${producerId}/alerts`, prefs);

/**
 * Fill or empty the heart now, ask the server, take it back on a refusal.
 * @param {boolean} next
 * @param {(on: boolean) => void} show
 * @param {() => Promise<unknown>} request
 * @returns {Promise<"done" | "gone" | "failed">} «gone»: she removed something
 *   the server no longer had, so the empty heart is right (MEH-730)
 */
async function flip(next, show, request) {
  show(next);
  try {
    await request();
    return "done";
  } catch (err) {
    if (!next && /** @type {any} */ (err)?.response?.status === 404) return "gone";
    show(!next);
    return "failed";
  }
}

/**
 * @param {string | number} producerId @param {boolean} next
 * @param {(on: boolean) => void} setHeart the button's own state
 */
export function setFavorite(producerId, next, setHeart) {
  // A save still waiting in the browser must not bring it back later.
  if (!next) forgetGuestFavorites([String(producerId)]);
  return flip(
    next,
    (on) => {
      setHeart(on);
      setFavoritedLocal(producerId, on);
    },
    () => (next ? postFavorite(producerId) : deleteFavorite(producerId)),
  );
}

/**
 * @param {string} itemType @param {string | number} itemId @param {boolean} next
 * @param {(on: boolean) => void} setHeart the button's own state
 */
export function setSavedItem(itemType, itemId, next, setHeart) {
  return flip(
    next,
    (on) => {
      setHeart(on);
      setSavedLocal(itemType, itemId, on);
    },
    () =>
      next
        ? api.post(`/users/me/saved/${itemType}/${itemId}`)
        : api.delete(`/users/me/saved/${itemType}/${itemId}`),
  );
}

const HINT_KEY = "favorite_hint_shown";

/** True once per browser: the first save gets the longer line that says where saved things are. */
export function takeFirstSaveHint() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- read inside a click or submit handler, after the page is on screen
    if (localStorage.getItem(HINT_KEY)) return false;
    localStorage.setItem(HINT_KEY, "1");
    return true;
  } catch {
    return false; // storage blocked: the short line
  }
}
