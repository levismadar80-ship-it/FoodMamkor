// @ts-check
/**
 * MEH-1943 chunk 3 — code→copy resolver for the delivery 422s from
 * backend/app/services/delivery_validation.py (owner PUT /producers/me and
 * admin PUT /admin/producers/{id} both run them).
 *
 * The backend sends `{code, message, params}`; the copy lives in
 * `dashboard.producer.delivery.errors.<code>` (he = the backend's sentence
 * word for word, en = its direct translation). Both consumers — the owner
 * DeliveryCard and the admin ProducerForm — pass a translator scoped to
 * `dashboard.producer.delivery`, so the sentence has ONE home in messages/*.json.
 *
 * Unknown codes return null so `detailToMessage` falls back to `message`.
 * No Hebrew in this file on purpose: that is what the ticket removes.
 */
import SHARED from "@/lib/server-form-constants.json";

// The codes are the server's (services/delivery_validation.py *_DETAIL), read
// from the generated server-form-constants.json; each has its copy under
// errors.<code> (__tests__/DeliveryErrorCodes.test.jsx checks both locales).
export const DELIVERY_ERROR_CODES = new Set(Object.keys(SHARED.delivery_errors));

/**
 * @param {(key: string) => string} tDelivery translator scoped to
 *   `dashboard.producer.delivery`
 * @returns {(code: string) => (string | null)}
 */
export function makeDeliveryCodeResolver(tDelivery) {
  return (code) => (DELIVERY_ERROR_CODES.has(code) ? tDelivery(`errors.${code}`) : null);
}
