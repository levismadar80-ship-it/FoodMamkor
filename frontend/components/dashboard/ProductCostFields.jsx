// @ts-check
"use client";
/**
 * Module:   ProductCostFields
 * Purpose:  «כמה עולה לכם להכין» in the owner's product form (MEH-3962, after
 *           Cake it): what one unit costs in materials and packaging, and in
 *           the owner's own work, so the orders screen can say what is left
 *           from each order. Only the owner sees it; the public page never
 *           carries these fields (backend OwnerProductOut only).
 * Does NOT: save (ProductsSection sends costPayload in the add / edit body),
 *           do the pricing math (CostCalculator.jsx asks five questions and
 *           uses lib/pricing-calculator.js), or keep a recipe (Sapir 9/12:
 *           one cost per product first, recipes later).
 * Related:  components/dashboard/ProductMoreFields.jsx (mount + hasMoreDetails),
 *           backend/app/schemas/catalog.py cost_*_agorot (0 – 1,000,000).
 * History:  MEH-3962 (creation); MEH-4896 (the calculator in place of the link).
 */

import { useTranslations } from "next-intl";
import { agorotFromInput, shekelsPlain } from "@/lib/product-orders"; // REUSES: the dashboard's one money-field reader
import Input from "@/components/ui/Input";
import CostCalculator from "@/components/dashboard/CostCalculator"; // MEH-4896: five questions in place
import { agorotToShekels } from "@/lib/money";
import FieldLabel from "@/components/ui/FieldLabel";
import { MARKET } from "@/lib/site-region";
import SHARED from "@/lib/server-constants.json";

const MAX_SHEKELS = agorotToShekels(SHARED.field_range.ProductCreate.cost_materials_agorot.max);

/** Money string → agorot, null when blank, NaN when not an amount (lib/product-orders).
 * @param {unknown} raw */
export const costFieldAgorot = (raw) => agorotFromInput(raw, MAX_SHEKELS);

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

/** The id of the first cost field, for a link that leads to it. @param {string} idPrefix */
export const costFieldId = (idPrefix) => `${idPrefix}-cost-materials`;

/**
 * @param {{
 *   idPrefix: string,
 *   form: Record<string, any>,
 *   set: (patch: Record<string, any>) => void,
 *   tForm: (k: string) => string,
 * }} props
 */
export default function ProductCostFields({ idPrefix, form, set, tForm }) {
  const tErr = useTranslations("settings.products.errors");
  const errors = costErrors(form, tErr);
  return (
    <fieldset data-testid="product-cost-fields" className="space-y-2">
      <FieldLabel as="legend">{tForm("cost_heading")}</FieldLabel>
      <p className="font-body-sm text-xs text-text-secondary">{tForm("cost_help")}</p>
      <CostInput idPrefix={idPrefix} name="cost_materials" value={form.cost_materials} error={errors.cost_materials} set={set} tForm={tForm} />
      <CostInput idPrefix={idPrefix} name="cost_labour" value={form.cost_labour} error={errors.cost_labour} set={set} tForm={tForm} />
      <CostCalculator priceUnit={form.price_unit} max={MAX_SHEKELS} set={set} tForm={tForm} />
    </fieldset>
  );
}

/**
 * One money field; `name` is the form key, and the id / test id / copy keys follow it.
 * @param {{ idPrefix: string, name: "cost_materials" | "cost_labour", value: unknown, error?: string, set: (patch: Record<string, any>) => void, tForm: (k: string) => string }} props
 */
function CostInput({ idPrefix, name, value, error, set, tForm }) {
  const slug = name.replace("_", "-");
  return (
    <Input
      id={`${idPrefix}-${slug}`}
      data-testid={`product-${slug}-input`}
      size="sm"
      startAdornment={MARKET.currencySymbol}
      inputMode="decimal"
      label={tForm(`${name}_label`)}
      value={String(value ?? "")}
      placeholder={tForm(`${name}_placeholder`)}
      error={error}
      onChange={(event) => set({ [name]: event.target.value })}
    />
  );
}
