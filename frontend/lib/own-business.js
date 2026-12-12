// @ts-check

/**
 * Module:   own-business
 * Purpose:  MEH-3691 — whether the signed-in account owns this business, the
 *           one test behind «a business does not buy from itself» on the
 *           client: no cart on its own page, no reserve on its own bag, no
 *           join of its own group buy. The server refuses each with a 403
 *           (backend/app/services/own_business.py); this only hides the
 *           controls that would meet it.
 * Does NOT: decide what an owner may edit (that is ownership in the
 *           dashboard), or look at staff (users.producer_id means owner).
 * History:  MEH-3691 (04/12: one owner for the three copies, rule of two).
 */

/**
 * @param {{ producer_id?: string | null } | null | undefined} user
 * @param {string | null | undefined} producerId
 * @returns {boolean}
 */
export function ownsBusiness(user, producerId) {
  return Boolean(user?.producer_id) && Boolean(producerId) && String(user?.producer_id) === String(producerId);
}
