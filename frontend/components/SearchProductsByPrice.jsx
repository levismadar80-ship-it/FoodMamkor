// @ts-check
"use client";
/**
 * Module:   SearchProductsByPrice
 * Purpose:  The products of a search in the order and under the price the
 *           visitor picked in «סינון», and the «מיון מוצרים» choice itself.
 * Does NOT: sort (the server does, over every match), or draw the row
 *           (components/SearchProductRow.jsx).
 * Related:  components/public/ProductPriceFilter.jsx (the pills),
 *           components/ProducersClient.jsx (the caller)
 * History:  MEH-4467 (creation, Sapir 30/12/2026)
 */
import { useState } from "react";
import { ProductSortChoice } from "@/components/public/ProductPriceFilter";
import { useSearchProducts } from "@/components/SearchProductRow";
import { trackEvent } from "@/lib/analytics";
import SHARED from "@/lib/server-constants.json";

/**
 * @param {string} query
 * @param {Record<string, unknown>} chips the filters that are on; the price ones
 *   narrow the products too, and with both limits lit the lower one counts
 */
export function useSearchProductsByPrice(query, chips) {
  const [sort, setSort] = useState(/** @type {import("@/lib/product-price-order").ProductSort} */ ("default"));
  const upTo = SHARED.price_limits.find((limit) => chips[`price_${limit}`]) ?? null;
  const products = useSearchProducts(query, false, { sort, upTo });
  // Nothing to sort under two.
  const offered = query && (products.cards.length > 1 || sort !== "default");
  const sortChoice = offered ? (
    <ProductSortChoice from="search" value={sort} onChange={(next) => {
      trackEvent("product_price_filter", { from: "search", sort: next });
      setSort(next);
    }} />
  ) : null;
  return { products, sortChoice };
}
