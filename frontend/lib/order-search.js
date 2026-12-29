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
import { withChangedOrder } from "@/lib/punch-card";
import SHARED from "@/lib/server-constants.json";

// The server's bounds (product_order_search.py SEARCH_MIN / SEARCH_MAX).
const SEARCH_MIN = SHARED.order_search_min;
export const SEARCH_MAX = SHARED.order_search_max;
// A search starts once she stops typing for this long.
const TYPING_PAUSE_MS = 300;

/** @param {string} q @returns {Promise<{ orders: any[], total: number }>} */
async function searchOrders(q) {
  const { data } = await api.get("/producers/me/product-orders", { params: { q, limit: PAGE_LIMIT } });
  const { orders, total } = ListBusinessOrdersProducersMeProductOrdersGetResponse.parse(data);
  return { orders, total };
}

/**
 * The search box's state. `active` is false while the field holds fewer than
 * SEARCH_MIN characters, and the board shows its usual lists.
 */
export function useOrderSearch() {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState(/** @type {{ q: string, orders: any[] | null, total: number } | null} */ (null));
  const asked = query.trim();
  const active = asked.length >= SEARCH_MIN;
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!active) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      searchOrders(asked)
        .then(({ orders, total }) => live && setFound({ q: asked, orders, total }))
        .catch(() => live && setFound({ q: asked, orders: null, total: 0 }));
    }, TYPING_PAUSE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [active, asked, attempt]);

  const current = found && found.q === asked ? found : null;
  /** @param {string} next what the field holds now */
  const type = (next) => {
    // Cleared: a search typed again later reads afresh, never an old answer.
    if (next.trim().length < SEARCH_MIN) setFound(null);
    setQuery(next);
  };
  /** A card changed (confirmed, paid…): show the new state in the results. */
  const replace = (/** @type {any} */ order) =>
    setFound((f) => (f && f.orders ? { ...f, orders: withChangedOrder(f.orders, order) } : f));
  return {
    query,
    setQuery: type,
    active,
    loading: active && current === null,
    failed: Boolean(current && current.orders === null),
    orders: current?.orders ?? [],
    // More orders match than one page shows (the newest are shown).
    total: current?.total ?? 0,
    replace,
    /** «נסו שוב»: the same words again. */
    retry: () => {
      setFound(null);
      setAttempt((n) => n + 1);
    },
  };
}
