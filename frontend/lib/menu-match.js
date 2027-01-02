// @ts-check
/**
 * Module:   menu-match
 * Purpose:  A name the owner types as «פריט שלא בתפריט» that is on the menu
 *           after all: the menu lines to offer instead. Typed by hand the item
 *           leaves the daily stock as it was and stands twice in «מה להכין».
 * Does NOT: guess. Only the same name counts (case, spaces and quote marks
 *           apart), a product's own or one size's; part of a name does not.
 * Related:  components/dashboard/orders/FreeLines.jsx (asks), OrderEditDialog.jsx
 *           and orders/new/ManualOrderClient.jsx (each adds its own way)
 * History:  MEH-4821 (creation, Sapir 01/01/2027: «is anything doubled?»)
 */

import { lineKey, variantsOf } from "@/lib/product-variants";

/** @typedef {{ key: string, name: string, base: string, priceAgorot: number }} MenuRow */

const plainDishName = (/** @type {string} */ name) => name.toLowerCase().replace(/["'\u05f3\u05f4\u2018-\u201f]/g, "").split(/\s+/).filter(Boolean).join(" ");

/** @template {{ name: string, base: string }} T @param {string} typed @param {T[]} rows @returns {T[]} */
export function menuMatches(typed, rows) {
  const name = plainDishName(typed);
  if (!name) return [];
  const exact = rows.filter((row) => plainDishName(row.name) === name);
  return exact.length > 0 ? exact : rows.filter((row) => plainDishName(row.base) === name);
}

/**
 * What can be added with one tap: in stock, each size a row of its own, and no
 * dish with a choice that must be made.
 * @param {any[]} products the order menu's products @returns {MenuRow[]}
 */
export function menuRows(products) {
  return products
    .filter((p) => p.in_stock && !(p.option_groups ?? []).some((/** @type {any} */ g) => g.min_select > 0)) // guard-ok: the order menu's in_stock is the whole answer
    .flatMap((p) => {
      const sizes = variantsOf(p);
      if (sizes.length === 0) return [{ key: lineKey(p.id, null), name: p.name, base: p.name, priceAgorot: p.price_max_agorot }];
      return sizes.filter((v) => v.in_stock).map((v) => ({ key: lineKey(p.id, v.id), name: `${p.name} · ${v.name}`, base: p.name, priceAgorot: v.price_agorot ?? p.price_max_agorot })); // guard-ok: the same, for a size
    });
}
