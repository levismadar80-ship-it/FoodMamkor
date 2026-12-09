// @ts-check
/**
 * Module:   order-search
 * Purpose:  The owner's order search: what she typed → the matching orders of
 *           every status, newest first (GET /producers/me/product-orders?q=).
 * Does NOT: load the board's own lists (lib/product-orders.js loadOrders).
 * Related:  backend/app/services/product_order_search.py (the match),
 *           components/dashboard/orders/OrderSearch.jsx (the field)
 * History:  MEH-4518 (creation).
 */

import { useEffect, useState } from "react";

import api from "@/lib/api";
import { ListBusinessOrdersProducersMeProductOrdersGetResponse } from "@/lib/generated/api.zod";
import { PAGE_LIMIT } from "@/lib/product-orders";

// The server's bounds (product_order_search.py SEARCH_MIN / SEARCH_MAX).
const SEARCH_MIN = 2;
export const SEARCH_MAX = 60;
// A search starts once she stops typing for this long.
const TYPING_PAUSE_MS = 300;

/** @param {string} q @returns {Promise<any[]>} */
async function searchOrders(q) {
  const { data } = await api.get("/producers/me/product-orders", { params: { q, limit: PAGE_LIMIT } });
  return ListBusinessOrdersProducersMeProductOrdersGetResponse.parse(data).orders;
}

/**
 * The search box's state. `active` is false while the field holds fewer than
 * SEARCH_MIN characters, and the board shows its usual lists.
 */
export function useOrderSearch() {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState(/** @type {{ q: string, orders: any[] | null } | null} */ (null));
  const asked = query.trim();
  const active = asked.length >= SEARCH_MIN;

  useEffect(() => {
    if (!active) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      searchOrders(asked)
        .then((orders) => live && setFound({ q: asked, orders }))
        .catch(() => live && setFound({ q: asked, orders: null }));
    }, TYPING_PAUSE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [active, asked]);

  const current = found && found.q === asked ? found : null;
  /** A card changed (confirmed, paid…): show the new state in the results. */
  const replace = (/** @type {any} */ order) =>
    setFound((f) => (f && f.orders ? { ...f, orders: f.orders.map((o) => (o.id === order.id ? order : o)) } : f));
  return {
    query,
    setQuery,
    active,
    loading: active && current === null,
    failed: Boolean(current && current.orders === null),
    orders: current?.orders ?? [],
    replace,
  };
}
