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
import Input from "@/components/ui/Input";
import CostCalculator from "@/components/dashboard/CostCalculator"; // MEH-4896: five questions in place
import { MAX_COST_SHEKELS, costErrors } from "@/lib/product-cost";
import { MARKET } from "@/lib/site-region";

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
      <legend className="font-body-sm text-sm font-semibold text-text-primary">{tForm("cost_heading")}</legend>
      <p className="font-body-sm text-xs text-text-secondary">{tForm("cost_help")}</p>
      <CostInput idPrefix={idPrefix} name="cost_materials" value={form.cost_materials} error={errors.cost_materials} set={set} tForm={tForm} />
      <CostInput idPrefix={idPrefix} name="cost_labour" value={form.cost_labour} error={errors.cost_labour} set={set} tForm={tForm} />
      <CostCalculator priceUnit={form.price_unit} max={MAX_COST_SHEKELS} set={set} tForm={tForm} />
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
