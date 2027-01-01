// @ts-check
/**
 * Module:   shop-rows
 * Purpose:  Which products a shop's list shows, and in what order: the leading
 *           one and the rest, after the chip, the search and the price choice.
 * Does NOT: hold the choices (ProductPriceFilter.jsx, ProducerSections.jsx) or
 *           set the shop's own order (lib/product-display-order.js).
 * Related:  lib/product-menu-filter.js, lib/product-price-order.js
 * History:  MEH-4467 (creation, Sapir 30/12/2026)
 */
import { popularProducts, visibleProducts } from "@/lib/product-menu-filter";
import { arrangeByPrice } from "@/lib/product-price-order";

/**
 * Every product of the shop, the leading one first.
 * @template P
 * @param {P | null | undefined} lead @param {P[]} grid
 * @returns {P[]}
 */
export function withLead(lead, grid) {
  return lead ? [lead, ...grid] : grid;
}

/**
 * In the shop's own order the leading product is the first row, so a chip or a
 * search filters it like the rest; above photos (`leadStays`) it always stands.
 * Ordered or filtered by price it is one of the list, in its own place.
 * @template {{ id: string }} P
 * @param {{ lead: P | null | undefined, grid: P[], popularIds: any, leadStays: boolean }} shop
 * @param {any} filters what visibleProducts takes, without `popular`
 * @param {({ now: Date } & Parameters<typeof arrangeByPrice>[1]) | null} byPrice null = the shop's own order
 * @returns {{ gridProducts: P[], leadShown: P[] }}
 */
export function shopRows({ lead, grid, popularIds, leadStays }, filters, byPrice) {
  const shown = (/** @type {P[]} */ rows) => visibleProducts(rows, { ...filters, popular: popularProducts(rows, popularIds) });
  if (byPrice) return { gridProducts: arrangeByPrice(shown(withLead(lead, grid)), byPrice, byPrice.now), leadShown: [] };
  const leading = withLead(lead, []);
  return { gridProducts: shown(grid), leadShown: leadStays ? leading : shown(leading) };
}
