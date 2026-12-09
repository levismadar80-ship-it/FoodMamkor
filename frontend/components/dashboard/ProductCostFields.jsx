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
 *           do the pricing math (lib/pricing-calculator.js — the guide's
 *           calculator is linked, not copied), or keep a recipe (Sapir 9/12:
 *           one cost per product first, recipes later).
 * Related:  components/dashboard/ProductMoreFields.jsx (mount + hasMoreDetails),
 *           backend/app/schemas/catalog.py cost_*_agorot (0 – 10,000,000).
 * History:  MEH-3962 (creation).
 */

import { useTranslations } from "next-intl";
import { Link as LocaleLink } from "@/i18n/navigation";
import { parseCostInput } from "@/lib/pricing-calculator"; // REUSES: how a ₪ field reads «1,250.5»
import { agorotToShekels, shekelsToAgorot } from "@/lib/money";
import Input from "@/components/ui/Input";

const MAX_SHEKELS = 100_000; // = backend le=10_000_000 agorot
const CALCULATOR_HREF = "/about/for-businesses/guides/product-pricing";

/** ₪ string → agorot, null when blank, NaN when not a number or out of range.
 * @param {unknown} raw */
export function costFieldAgorot(raw) {
  if (String(raw ?? "").trim() === "") return null;
  const shekels = parseCostInput(raw);
  if (Number.isNaN(shekels) || shekels < 0 || shekels > MAX_SHEKELS) return Number.NaN;
  return shekelsToAgorot(shekels);
}

/** agorot from the API → the field's ₪ string («12.5»), blank when unset.
 * @param {number | null | undefined} agorot */
const costFieldText = (agorot) => (agorot === null || agorot === undefined ? "" : String(agorotToShekels(agorot)));

/** The edit form's two cost keys, filled from a saved product.
 * @param {{ cost_materials_agorot?: number | null, cost_labour_agorot?: number | null }} product */
export function costFormFields(product) {
  return {
    cost_materials: costFieldText(product.cost_materials_agorot),
    cost_labour: costFieldText(product.cost_labour_agorot),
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

/** Field → error message for a cost that is not a ₪ amount.
 * @param {Record<string, any>} form @param {(k: string) => string} tErr */
export function costErrors(form, tErr) {
  return {
    ...(notAnAmount(form.cost_materials) && { cost_materials: tErr("cost_invalid") }),
    ...(notAnAmount(form.cost_labour) && { cost_labour: tErr("cost_invalid") }),
  };
}

/** @param {Record<string, any>} form */
export const hasCost = (form) => [form.cost_materials, form.cost_labour].some((raw) => String(raw ?? "").trim() !== "");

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
      <LocaleLink href={CALCULATOR_HREF} target="_blank" className="font-body-sm text-sm text-primary underline" data-testid="product-cost-calculator-link">
        {tForm("cost_calculator_link")}
      </LocaleLink>
    </fieldset>
  );
}

/**
 * One ₪ field; `name` is the form key, and the id / test id / copy keys follow it.
 * @param {{ idPrefix: string, name: "cost_materials" | "cost_labour", value: unknown, error?: string, set: (patch: Record<string, any>) => void, tForm: (k: string) => string }} props
 */
function CostInput({ idPrefix, name, value, error, set, tForm }) {
  const slug = name.replace("_", "-");
  return (
    <Input
      id={`${idPrefix}-${slug}`}
      data-testid={`product-${slug}-input`}
      size="sm"
      inputMode="decimal"
      label={tForm(`${name}_label`)}
      value={String(value ?? "")}
      placeholder={tForm(`${name}_placeholder`)}
      error={error}
      onChange={(event) => set({ [name]: event.target.value })}
    />
  );
}
