// @ts-check
/**
 * Module:   signature-product
 * Purpose:  The one product a business page features («המוצר המוביל»),
 *           read from the business row.
 * Does NOT: render anything; ProducerSections shows it, BusinessChatPrompt
 *           turns it into a suggested question.
 * History:  Moved out of ProducerSections (PR #3048 rule) so the desktop
 *           side column's assistant box reads the same product (16/12).
 */

/**
 * The featured product, or null. By id when the business set one; by name
 * only when no id is set, so a deleted row's name never marks another row
 * (reviewer finding on PR #3048).
 *
 * @param {any} producer
 * @returns {any | null}
 */
export function signatureProductOf(producer) {
  const products = producer?.products || [];
  if (producer?.top_product_id != null) {
    return products.find((/** @type {any} */ p) => p.id === producer.top_product_id) || null;
  }
  const name = producer?.top_product_name;
  if (!name) return null;
  return products.find((/** @type {any} */ p) => p.name?.trim() === name.trim()) || null;
}
