// @ts-check
/**
 * Module:   use-pricing-sheet
 * Purpose:  Everything typed in the pricing calculator (MEH-4124), as one
 *           value that is kept in this browser, so the owner can close the
 *           page and go on later.
 * Touches:  localStorage `mehamakor.pricing_sheet`, only after a change: a
 *           visit stores nothing, and going back to the example removes it.
 *           Never sent anywhere. Goes on sign-out (lib/browser-storage.js).
 * Does NOT: price anything (lib/pricing-calculator.js, lib/pricing-ingredients.js).
 * Related:  components/PricingCalculator.jsx
 */
import { useRef } from "react";
import { PRICING_EXAMPLE } from "@/lib/pricing-calculator";
import { readIngredient } from "@/lib/pricing-ingredients";
import { useHydrated } from "@/lib/use-client-store";
import { useSeededState } from "@/lib/use-seeded-state";

const KEY = "mehamakor.pricing_sheet";

/** @typedef {import("@/lib/pricing-ingredients").Ingredient} Ingredient */
/**
 * @typedef {{ values: Record<string, string>, own: string[], event: boolean,
 *   vat: boolean, byWeight: boolean, byItem: boolean, items: Ingredient[], charged: string }} Sheet
 *   own: fields she typed or a fill gave; the rest still hold the example
 *   byItem: the ingredients are listed one by one (`items`), not one sum
 *   charged: the price she charges today
 */

/** @returns {Sheet} */
export const exampleSheet = () => ({
  values: { ...PRICING_EXAMPLE }, own: [], event: false, vat: false, byWeight: false, byItem: false, items: [], charged: "",
});

/** What was kept, checked field by field: a broken value must not break the page on every visit.
 * @param {string | null} raw @returns {Sheet | null} */
export function parseSheet(raw) {
  try {
    const kept = JSON.parse(raw ?? "null");
    if (!kept || typeof kept !== "object" || !kept.values) return null;
    const sheet = exampleSheet();
    for (const name of Object.keys(sheet.values)) {
      if (typeof kept.values[name] === "string") sheet.values[name] = kept.values[name];
    }
    for (const flag of /** @type {const} */ (["event", "vat", "byWeight", "byItem"])) sheet[flag] = kept[flag] === true;
    if (Array.isArray(kept.own)) sheet.own = kept.own.filter((/** @type {string} */ name) => name in sheet.values);
    if (Array.isArray(kept.items)) sheet.items = kept.items.map(readIngredient).filter(Boolean);
    if (typeof kept.charged === "string") sheet.charged = kept.charged;
    return sheet;
  } catch {
    return null;
  }
}

function readSheet() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- fills fields that are already drawn at their size; the list of ingredients is the one part that can grow, and only for the owner who made it
    return parseSheet(window.localStorage.getItem(KEY));
  } catch {
    return null; // storage blocked
  }
}

/** @param {Sheet} sheet @returns {boolean} is it kept in this browser now */
function keepSheet(sheet) {
  try {
    const raw = JSON.stringify(sheet);
    if (raw === JSON.stringify(exampleSheet())) {
      window.localStorage.removeItem(KEY);
      return false;
    }
    window.localStorage.setItem(KEY, raw);
    return true;
  } catch {
    return false; // storage blocked or full: the page works, and does not say «saved»
  }
}

/**
 * @returns {{ sheet: Sheet, change: (fn: (old: Sheet) => Sheet) => void, kept: boolean, restored: boolean }}
 *   kept: it is saved in this browser now · restored: and it was there when the page opened
 */
export function usePricingSheet() {
  const hydrated = useHydrated();
  const [state, setState] = useSeededState(hydrated, () => {
    const found = hydrated ? readSheet() : null;
    return { sheet: found ?? exampleSheet(), kept: found !== null, restored: found !== null };
  });
  // The newest value: «ביטול» in a message is pressed after later changes.
  const latest = useRef(/** @type {Sheet | null} */ (null));
  const change = (/** @type {(old: Sheet) => Sheet} */ fn) => {
    const sheet = fn(latest.current ?? state.sheet);
    latest.current = sheet;
    const kept = keepSheet(sheet);
    // Back at the example nothing is kept, so the page opens anew.
    setState((old) => ({ sheet, kept, restored: old.restored && kept }));
  };
  return { ...state, change };
}
