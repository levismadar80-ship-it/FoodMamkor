// @ts-check
"use client";
/**
 * Module:   useMoreFromBusiness
 * Purpose:  Up to three other listings of the business whose offer is open,
 *           for «more from this business» at the end of the offer's page.
 * Does NOT: report a failed read: the block is an extra, so it stays away.
 * Related:  components/offer-detail/MoreFromBusiness.jsx (draws them)
 * History:  MEH-4467
 */
import { useEffect, useState } from "react";

const MORE_SHOWN = 3;

/**
 * @param {string | null | undefined} businessId
 * @param {string | null | undefined} ownId the listing the page shows, left out of the list
 * @param {(businessId: string) => Promise<any[]>} read a module-level function, so it stays the same between renders
 * @returns {any[]}
 */
export default function useMoreFromBusiness(businessId, ownId, read) {
  const [found, setFound] = useState(/** @type {{ businessId?: string, list: any[] }} */ ({ list: [] }));
  useEffect(() => {
    if (!businessId) return undefined;
    let live = true;
    read(businessId)
      .then((list) => live && setFound({ businessId, list: Array.isArray(list) ? list : [] }))
      .catch(() => live && setFound({ businessId, list: [] }));
    return () => {
      live = false;
    };
  }, [businessId, read]);
  // The answer is kept with its business, so another page never shows it.
  if (!businessId || found.businessId !== businessId) return [];
  return found.list.filter((other) => String(other.id) !== String(ownId)).slice(0, MORE_SHOWN);
}
