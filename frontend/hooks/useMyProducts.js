// @ts-check
"use client";

/**
 * Module:   useMyProducts
 * Purpose:  The signed-in business's own products (GET /producers/me/products,
 *           drafts already left out by the route), for a picker that fills a
 *           form from one of them. An error or a non-list answer is an empty
 *           list: the picker then simply does not appear.
 * Related:  components/GroupBuyProductPicker.jsx,
 *           components/dashboard/RescueItemFields.jsx (MEH-4421).
 * History:  MEH-4421 (extracted from GroupBuyProductPicker, clone-ratchet).
 */

import { useEffect, useState } from "react";
import api from "@/lib/api";

/** @returns {any[]} */
export default function useMyProducts() {
  const [products, setProducts] = useState(/** @type {any[]} */ ([]));
  useEffect(() => {
    let alive = true;
    api
      .get("/producers/me/products")
      .then((r) => {
        if (alive && Array.isArray(r.data)) setProducts(r.data);
      })
      .catch(() => { /* a failed read keeps the empty list; lib/api.js already sent a 5xx or a lost answer to Sentry */ });
    return () => {
      alive = false;
    };
  }, []);
  return products;
}
