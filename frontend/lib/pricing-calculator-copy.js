// @ts-check
/**
 * Module:   pricing-calculator-copy
 * Purpose:  The full words of the pricing guide's calculator. The questions it
 *           shares with the product form's cost calculator live once, in
 *           settings.products.form (the dashboard is not sent the `guides`
 *           messages), and are put back in their places here (MEH-4896).
 * Does NOT: compute (lib/pricing-calculator.js) or render
 *           (components/PricingCalculator.jsx).
 * Related:  components/dashboard/CostCalculator.jsx,
 *           app/[locale]/about/for-businesses/guides/product-pricing/page.js.
 * History:  MEH-4896 (creation, 27/12/2026).
 */

/** @typedef {Record<string, Record<string, string>>} FieldCopy */

/** @param {FieldCopy} own @param {FieldCopy} shared @returns {FieldCopy} */
function mergeFields(own, shared) {
  const names = new Set([...Object.keys(own), ...Object.keys(shared)]);
  return Object.fromEntries([...names].map((name) => [name, { ...own[name], ...shared[name] }]));
}

/**
 * @param {Record<string, any>} guide  guides.pricing_calculator
 * @param {Record<string, any>} form   settings.products.form
 * @returns {Record<string, any>}
 */
export function pricingCalculatorCopy(guide, form) {
  return {
    ...guide,
    fields: mergeFields(guide.fields, form.cost_calc_fields),
    fields_kg: mergeFields(guide.fields_kg, form.cost_calc_fields_kg),
  };
}
