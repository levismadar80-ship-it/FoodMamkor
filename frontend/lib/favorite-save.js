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
 * Does NOT: decide what a guest's tap does, count, or show a message: the
 *           hearts' messages are lib/use-heart-save.jsx's.
 * Related:  components/FavoriteButton.jsx, CardHeart.jsx, SaveButton.jsx,
 *           ProducerUpdatesButton.jsx, AlertPrefsPanel.jsx,
 *           lib/guest-favorites-merge.js, lib/watch-favorited.js ·
 *           scripts/checks/one-owner-per-job.json (job `favorite-toggle`)
 * History:  MEH-4467 (creation: five hand-made copies).
 */
import api from "@/lib/api";
import { favoritesSession, setFavoritedLocal } from "@/lib/favorites-cache";
import { forgetGuestFavorites } from "@/lib/guest-favorites";
import { setSavedLocal } from "@/lib/saved-cache";

/**
 * What a removal answered: sent back with the next save, the server restores
 * the update settings and the place in the list (services/favorite_undo.py).
 * No screen fills `saved_at` or `alerts` itself: «ביטול» sends back what the
 * removal answered, as it came (FavoriteUndoIn, SavedUndoIn).
 * @typedef {{ saved_at?: string | null, alerts?: Record<string, any> | null }} Undo
 */

/** The bare call, for a caller that keeps the lists itself. @param {string | number} producerId @param {Undo} [undo] */
export const postFavorite = (producerId, undo) => api.post(`/users/me/favorites/${producerId}`, ...(undo ? [undo] : []));
/** @param {string | number} producerId */
export const deleteFavorite = (producerId) => api.delete(`/users/me/favorites/${producerId}`);

/** What the person hears about, for a business already saved. @param {string | number} producerId @param {Record<string, any>} prefs */
export const putFavoriteAlerts = (producerId, prefs) => api.put(`/users/me/favorites/${producerId}/alerts`, prefs);

// «ביטול» on its way to the server, by what it brings back. A tap on the same
// heart waits for it: otherwise the plain save may land first and the update
// settings are lost, and a card counts one save twice.
/** @type {Map<string, Promise<boolean>>} */
const comingBack = new Map();

/**
 * «ביטול» on a removal that already happened. The heart fills only after the
 * server has it back: the updates button reads its settings at that moment.
 * @param {string} key @param {(on: boolean) => void} show @param {() => Promise<unknown>} save
 * @returns {() => Promise<boolean>} false: not brought back, say so
 */
function restorer(key, show, save) {
  const session = favoritesSession();
  const signedOut = () => session !== favoritesSession();
  const bringBack = async () => {
    if (signedOut()) return true; // another person's session: nothing to say
    try {
      await save();
    } catch {
      return signedOut();
    }
    if (!signedOut()) show(true);
    return true;
  };
  return () => {
    const going = bringBack().finally(() => comingBack.delete(key));
    comingBack.set(key, going);
    return going;
  };
}

/**
 * Fill or empty the heart now, ask the server, take it back on a refusal.
 * @param {string} key @param {boolean} next
 * @param {(on: boolean) => void} show
 * @param {() => Promise<any>} request
 * @param {(undo?: Undo) => Promise<unknown>} save the same thing, saved again
 * @param {(restore: () => Promise<boolean>) => void} [onRemoved]
 * @returns {Promise<"done" | "gone" | "failed">} «gone»: nothing was left to do.
 *   She removed something the server no longer had, so the empty heart is right
 *   (MEH-730), or saved what «ביטול» had just brought back.
 */
async function flip(key, next, show, request, save, onRemoved) {
  const back = next && comingBack.get(key);
  if (back && (await back)) return "gone";
  show(next);
  try {
    const res = await request();
    if (!next) onRemoved?.(restorer(key, show, () => save(res?.data?.undo)));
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
 * @param {(restore: () => Promise<boolean>) => void} [onRemoved] after a removal the server made
 */
export function setFavorite(producerId, next, setHeart, onRemoved) {
  // A save still waiting in the browser must not bring it back later.
  if (!next) forgetGuestFavorites([String(producerId)]);
  return flip(
    `business:${producerId}`,
    next,
    (on) => {
      setHeart(on);
      setFavoritedLocal(producerId, on);
    },
    () => (next ? postFavorite(producerId) : deleteFavorite(producerId)),
    (undo) => postFavorite(producerId, undo),
    onRemoved,
  );
}

/**
 * @param {string} itemType @param {string | number} itemId @param {boolean} next
 * @param {(on: boolean) => void} setHeart the button's own state
 * @param {(restore: () => Promise<boolean>) => void} [onRemoved] after a removal the server made
 */
export function setSavedItem(itemType, itemId, next, setHeart, onRemoved) {
  return flip(
    `${itemType}:${itemId}`,
    next,
    (on) => {
      setHeart(on);
      setSavedLocal(itemType, itemId, on);
    },
    () => (next ? api.post(`/users/me/saved/${itemType}/${itemId}`) : api.delete(`/users/me/saved/${itemType}/${itemId}`)),
    (undo) => api.post(`/users/me/saved/${itemType}/${itemId}`, undo),
    onRemoved,
  );
}
