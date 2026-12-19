// @ts-check
/**
 * Module:   product-diet-keys
 * Purpose:  Per-product diet flags as a list of i18n keys, shared by the
 *           product sheet and the product rows so both say the same thing.
 * Does NOT: render anything or know the copy (keys live under
 *           producer.detail.sections.products.diet).
 * History:  MEH-4467 (moved out of components/public/ProductSheet.jsx so the
 *           business page can load the sheet lazily).
 */

// ProductOut field → i18n key under producer.detail.sections.products.diet.
// Only flags that are strictly `true` render, so a product with every flag
// false shows NO chip row at all (not an empty one).
const DIET_FLAGS = [
  { field: "is_gluten_free", key: "gluten_free" },
  { field: "is_vegan", key: "vegan" },
  { field: "is_vegetarian", key: "vegetarian" },
  { field: "is_lactose_free", key: "lactose_free" },
  // MEH-2473: owner-declared per product (ProductsSection); previously it lit
  // only the business-level badge and never showed on the product.
  { field: "is_no_added_sugar", key: "no_added_sugar" },
];

// PR #3974: the same per-product flags, as a list of i18n keys — shared by
// the sheet and the product rows so both say the same thing. A vegan product
// is vegetarian by definition (MEH-1438), so «צמחוני» is dropped next to
// «טבעוני»: two pills for one claim is the noise Sapir flagged.
export function productDietKeys(product) {
  if (!product) return [];
  return DIET_FLAGS.filter((f) => product[f.field] === true)
    .filter((f) => !(f.key === "vegetarian" && product.is_vegan === true))
    .map((f) => f.key);
}
