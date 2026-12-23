// @ts-check
/**
 * Module:   guest-favorites-merge
 * Purpose:  Move what a guest saved in this browser to the account that just
 *           signed in (MEH-4785), through the ordinary save endpoint.
 * Rules:    An id leaves the browser only when the server took it or said it
 *           never will (404: the business left the site). A network error, a
 *           429 or a 5xx keeps it for the next page load. The run stops when
 *           the session it started under ends, so nothing lands in the
 *           account of the next person who signs in.
 * Does NOT: show anything; lib/auth-context.js shows the toast.
 */
import api from "@/lib/api";
import {
  addFavoritesLocal,
  favoritesSession,
  refreshFavorites,
  setFavoritedLocal,
} from "@/lib/favorites-cache";
import {
  forgetGuestFavorites,
  getGuestFavoriteIds,
  isGuestFavorite,
} from "@/lib/guest-favorites";

const AT_ONCE = 4;

/** @type {{ session: number, promise: Promise<number> } | null} */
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
        if (result === "moved") moved += 1;
        if (result !== "kept") forgetGuestFavorites([id]);
        if (result !== "moved" && session === favoritesSession()) setFavoritedLocal(id, false);
      }),
    );
    if (session !== favoritesSession()) return moved;
  }
  // The list may have been read before the saves landed.
  if (moved) await refreshFavorites();
  return moved;
}

/**
 * Safe to call from several places at once: one run per session.
 * @param {{ producer_id?: string | null } | null | undefined} user
 * @returns {Promise<number>} how many businesses reached the account
 */
export function mergeGuestFavorites(user) {
  if (!user) return Promise.resolve(0);
  // An owner's own business has no heart to remove it with.
  if (user.producer_id) forgetGuestFavorites([user.producer_id]);
  const ids = getGuestFavoriteIds();
  if (!ids.length) return Promise.resolve(0);
  const session = favoritesSession();
  if (running?.session === session) return running.promise;
  const promise = run(ids, session).finally(() => {
    if (running?.promise === promise) running = null;
  });
  running = { session, promise };
  return promise;
}
