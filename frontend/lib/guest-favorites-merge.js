// @ts-check
/**
 * Module:   guest-favorites-merge
 * Purpose:  Move what a guest saved in this browser to the account that just
 *           signed in (MEH-4785), through the ordinary save endpoint.
 * Rules:    An id leaves the browser only when the server took it or said it
 *           never will (404: the business left the site). A network error, a
 *           429 or a 5xx keeps it for the next page load. The run stops when
 *           the session it started under ends, and signing out clears what is
 *           left (lib/auth-context.js), so nothing lands in the account of the
 *           next person who signs in. A suspended business answers 404 too,
 *           so a guest's save of it is not kept for its return.
 * Does NOT: show anything; lib/auth-context.js shows the toast.
 */
import api from "@/lib/api";
import {
  addFavoritesLocal,
  ensureFavoritesLoaded,
  favoritesSession,
  isInLoadedList,
  refreshFavorites,
  setFavoritedLocal,
} from "@/lib/favorites-cache";
import {
  forgetGuestFavorites,
  getGuestFavoriteIds,
  isGuestFavorite,
} from "@/lib/guest-favorites";

const AT_ONCE = 4;

/** @typedef {{ moved: number, kept: number }} MoveResult */

const NOTHING = { moved: 0, kept: 0 };

/** @type {{ session: number, promise: Promise<MoveResult> } | null} */
let running = null;

/** @param {string} id @returns {Promise<"moved" | "gone" | "kept">} */
async function moveOne(id) {
  try {
    await api.post(`/users/me/favorites/${id}`);
    return "moved";
  } catch (err) {
    const status = /** @type {any} */ (err)?.response?.status;
    return status === 404 || status === 422 ? "gone" : "kept";
  }
}

/** @param {string[]} ids @param {number} session */
async function run(ids, session) {
  let moved = 0;
  let kept = 0;
  /** @type {string[]} */
  const notMoved = [];
  // Filled at once, so the hearts do not blink empty while the saves travel.
  addFavoritesLocal(ids);
  // Oldest first: the account lists newest first, as the browser did.
  const queue = [...ids].reverse();
  while (queue.length) {
    const batch = queue.splice(0, AT_ONCE);
    await Promise.all(
      batch.map(async (id) => {
        // Un-hearted while waiting its turn.
        if (!isGuestFavorite(id)) return;
        const result = await moveOne(id);
        if (session !== favoritesSession()) return;
        if (result === "moved") {
          // Un-hearted while its save was on the way: her DELETE may have
          // reached the server first, so it is sent again after the save.
          if (!isGuestFavorite(id)) await api.delete(`/users/me/favorites/${id}`).catch(() => {});
          else moved += 1;
        } else {
          notMoved.push(id);
          if (result === "kept") kept += 1;
        }
        if (result !== "kept") forgetGuestFavorites([id]);
      }),
    );
    // Signed out on the way: nothing to tell the person who is here now.
    if (session !== favoritesSession()) return NOTHING;
  }
  if (notMoved.length) {
    // Empty only the hearts the account did not already have.
    await ensureFavoritesLoaded();
    if (session !== favoritesSession()) return NOTHING;
    for (const id of notMoved) if (!isInLoadedList(id)) setFavoritedLocal(id, false);
  }
  // The list may have been read before the saves landed.
  if (moved) await refreshFavorites();
  return session === favoritesSession() ? { moved, kept } : NOTHING;
}

/**
 * Safe to call from several places at once: one run per session.
 * @param {{ producer_id?: string | null } | null | undefined} user
 * @returns {Promise<MoveResult>} how many businesses reached the account, and
 *   how many wait in the browser for another try
 */
export function mergeGuestFavorites(user) {
  if (!user) return Promise.resolve(NOTHING);
  // An owner's own business has no heart to remove it with.
  if (user.producer_id) forgetGuestFavorites([user.producer_id]);
  const ids = getGuestFavoriteIds();
  if (!ids.length) return Promise.resolve(NOTHING);
  const session = favoritesSession();
  if (running?.session === session) return running.promise;
  const promise = run(ids, session).finally(() => {
    if (running?.promise === promise) running = null;
  });
  running = { session, promise };
  return promise;
}
