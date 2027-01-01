// @ts-check
/**
 * Module:   product-form
 * Purpose:  The values of the owner's product form: empty, of a saved product
 *           (edit), and of a new product started from another one («שכפול»).
 * Does NOT: validate or send (components/ProductsSection.jsx), or carry a
 *           copy's options, add-ons and ordering rules: the form does not show
 *           them, so the server takes them (backend/app/services/product_copy.py).
 * Related:  lib/use-duplicate-source.js (the same for events and workshops).
 * History:  MEH-4467 (creation: the first two moved from ProductsSection unchanged).
 */
import { costFormFields } from "@/components/dashboard/ProductCostFields";
import { seasonOver, seasonPayload } from "@/components/dashboard/ProductSeasonField";
import { alcoholFormFields } from "@/lib/alcohol-name";

/** @type {Record<string, any>} */
export const EMPTY_PRODUCT = {
  name: "", description: "", image_url: "", price_min: "", price_max: "", price_unit: "unit",
  is_gluten_free: false, is_vegan: false, is_vegetarian: false, is_lactose_free: false, is_no_added_sugar: false,
  ingredients: "", allergens: [], may_contain: [], storage_info: "", gluten_detail: "", nuts_detail: "",
  no_allergens: false, available_weekdays: null, available_from: null, available_until: null,
};

/** @param {Record<string, any>} product @returns {Record<string, any>} */
export function productFormValues(product) {
  return {
    name: product.name,
    description: product.description || "",
    image_url: product.image_url || "",
    price_min: product.price_min != null ? String(Number(product.price_min)) : "",
    price_max: product.price_max != null ? String(Number(product.price_max)) : "",
    price_unit: product.price_unit || "unit", // MEH-2936
    is_gluten_free: !!product.is_gluten_free,
    is_vegan: !!product.is_vegan,
    is_vegetarian: !!product.is_vegetarian,
    is_lactose_free: !!product.is_lactose_free,
    is_no_added_sugar: !!product.is_no_added_sugar, // MEH-1934
    ingredients: product.ingredients || "", // MEH-2662
    allergens: product.allergens || [],
    may_contain: product.may_contain || [], // MEH-3439
    storage_info: product.storage_info || "", // MEH-3444
    packaging_supervisor: product.packaging_supervisor || "", // MEH-4254
    packaging_stamp_url: product.packaging_stamp_url || "",
    packaging_stamp_status: product.packaging_stamp_status ?? null,
    gluten_detail: product.gluten_detail || "", // MEH-3442
    nuts_detail: product.nuts_detail || "",
    no_allergens: !!product.no_allergens, // MEH-3445
    ...alcoholFormFields(product), // MEH-3218
    available_weekdays: product.available_weekdays ?? null, // MEH-3618
    ...seasonPayload(product),
    ...costFormFields(product), // MEH-3962
  };
}

/**
 * The stamp is printed on the first product's package, so the copy starts with
 * none; and a season that ended would take the new product off the page at once.
 * @param {Record<string, any>} product @param {string} today YYYY-MM-DD
 */
export function productCopyValues(product, today) {
  return {
    ...productFormValues(product),
    packaging_supervisor: "",
    packaging_stamp_url: "",
    packaging_stamp_status: null,
    ...(seasonOver(product, today) && { available_from: null, available_until: null }),
  };
}
