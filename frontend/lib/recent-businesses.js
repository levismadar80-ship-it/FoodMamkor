// @ts-check
/**
 * Module:   recent-businesses
 * Purpose:  Read the businesses behind the recently viewed ids, for
 *           «צפית לאחרונה» on the home page and on the empty cart.
 * Touches:  GET /producers/{id}; drops ids the server answers 404 for from
 *           localStorage, so a strip reserves room for them once at most.
 * Does NOT: decide when the strip shows (recentLayout in lib/recently-viewed.js).
 * History:  MEH-11 / MEH-3080 (in use-home-page.js) · moved here 23/12/2026.
 */
import api from "@/lib/api";
import { ProducerDetailSchema } from "@/lib/schemas";
import { forgetRecentlyViewed } from "@/lib/recently-viewed";

/**
 * @param {Array<string | number>} ids
 * @returns {Promise<any[]>} the ones that exist and parse, in the same order
 */
export async function fetchRecentBusinesses(ids) {
  /** @type {Array<string | number>} */
  const gone = [];
  const rows = await Promise.all(
    ids.map((id) =>
      api
        // The public view even in an admin/owner session: previews are not discovery.
        .get(`/producers/${id}`, /** @type {any} */ ({ _noAuth: true, skipAuthRefresh: true }))
        // Rule 19: a malformed producer is dropped, never rendered.
        .then((r) => {
          const parsed = ProducerDetailSchema.safeParse(r.data);
          return parsed.success ? parsed.data : null;
        })
        .catch((err) => {
          if (err?.response?.status === 404) gone.push(id);
          return null;
        }),
    ),
  );
  forgetRecentlyViewed(gone);
  return rows.filter(Boolean);
}
