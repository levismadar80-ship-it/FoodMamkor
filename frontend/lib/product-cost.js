// @ts-check
/**
 * Module:   product-cost
 * Purpose:  The two cost fields of the owner's product form (MEH-3962): read,
 *           check and send what one unit costs in materials and in work.
 * Does NOT: draw the fields (components/dashboard/ProductCostFields.jsx).
 * Related:  lib/product-form.js, components/dashboard/ProductMoreFields.jsx,
 *           backend/app/schemas/catalog.py cost_*_agorot (0 – 1,000,000).
 * History:  Moved out of ProductCostFields.jsx, unchanged, so that lib/ does
 *           not import a component (MEH-4467).
 */
import { agorotFromInput, shekelsPlain } from "@/lib/product-orders"; // REUSES: the dashboard's one money-field reader
import { agorotToShekels } from "@/lib/money";
import SHARED from "@/lib/server-form-constants.json";

export const MAX_COST_SHEKELS = agorotToShekels(SHARED.field_range.ProductCreate.cost_materials_agorot.max);

/** Money string → agorot, null when blank, NaN when not an amount (lib/product-orders).
 * @param {unknown} raw */
export const costFieldAgorot = (raw) => agorotFromInput(raw, MAX_COST_SHEKELS);

/** The edit form's two cost keys, filled from a saved product.
 * @param {{ cost_materials_agorot?: number | null, cost_labour_agorot?: number | null }} product */
export function costFormFields(product) {
  return {
    cost_materials: shekelsPlain(product.cost_materials_agorot),
    cost_labour: shekelsPlain(product.cost_labour_agorot),
  };
}

/** @param {unknown} raw */
const notAnAmount = (raw) => Number.isNaN(costFieldAgorot(raw));

/** The add / edit body's cost fields: blank → null clears the stored cost.
 * Call only after costErrors(f) is empty.
 * @param {Record<string, any>} form */
export function costPayload(form) {
  return {
    cost_materials_agorot: costFieldAgorot(form.cost_materials),
    cost_labour_agorot: costFieldAgorot(form.cost_labour),
  };
}

/** Field → error message for a cost that is not a money amount.
 * @param {Record<string, any>} form @param {(k: string) => string} tErr */
export function costErrors(form, tErr) {
  return {
    ...(notAnAmount(form.cost_materials) && { cost_materials: tErr("cost_invalid") }),
    ...(notAnAmount(form.cost_labour) && { cost_labour: tErr("cost_invalid") }),
  };
}

/** Whether a cost field holds something that is not an amount — the panel stays open on it.
 * @param {Record<string, any>} form */
export const hasCostError = (form) => notAnAmount(form.cost_materials) || notAnAmount(form.cost_labour);

/** @param {Record<string, any>} form */
export const hasCost = (form) => [form.cost_materials, form.cost_labour].some((raw) => String(raw ?? "").trim() !== "");

/** One unit's cost in agorot as typed now, or null when none is filled or a field is not an amount.
 * @param {Record<string, any>} form @returns {number | null} */
export function unitCostAgorot(form) {
  if (!hasCost(form) || hasCostError(form)) return null;
  return (costFieldAgorot(form.cost_materials) ?? 0) + (costFieldAgorot(form.cost_labour) ?? 0);
}
