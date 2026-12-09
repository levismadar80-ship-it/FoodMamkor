// @ts-check
"use client";

/**
 * Module:   use-products-selection
 * Purpose:  The orders tab's products list state for MEH-4344: the search
 *           text, which products it shows, «בחירת כמה» on or off, and which
 *           products are ticked.
 * Touches:  nothing (no call). The bar that saves is ProductsBulkBar.jsx.
 * Does NOT: decide when the search box is shown (OrderProductsCard.jsx,
 *           SEARCH_FROM) or save anything.
 * Related:  OrderProductsCard.jsx
 * History:  MEH-4344 (creation, 06/12/2026)
 */

import { useMemo, useState } from "react";

/**
 * A name matches when it holds the search text, case and the spaces around
 * it ignored. An empty search matches everything.
 * @param {string} name
 * @param {string} query
 */
export function nameMatches(name, query) {
  const needle = query.trim().toLocaleLowerCase();
  return needle === "" || String(name ?? "").toLocaleLowerCase().includes(needle);
}

/** @param {any[] | null} products */
export default function useProductsSelection(products) {
  const [query, setQuery] = useState("");
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState(/** @type {string[]} */ ([]));
  const shown = useMemo(
    () => (products ?? []).filter((p) => nameMatches(p.name, query)),
    [products, query],
  );
  // Only the ticks the search shows count and are sent: a product she
  // cannot see is not changed under her (MEH-4344 review).
  const shownIds = new Set(shown.map((p) => String(p.id)));
  const selectedShown = selected.filter((id) => shownIds.has(id));
  const toggle = (/** @type {string} */ id) =>
    setSelected((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]));
  const setMode = (/** @type {boolean} */ on) => {
    setSelecting(on);
    // Leaving «בחירת כמה» drops the ticks: coming back starts clean.
    if (!on) setSelected([]);
  };
  return { query, setQuery, shown, selecting, setMode, selected, selectedShown, setSelected, toggle };
}
