// @ts-check
/**
 * MEH-4406 (Edentory lessons, 14/12): the shopper's own questions on /about,
 * the page a reader opens to learn how the site works. Kept apart from
 * lib/hub-faq.js so /about imports only its own namespace.
 */
export const SHOPPER_FAQ = Object.freeze({
  namespace: "shopper_faq",
  keys: Object.freeze(["how", "pay", "payment_request", "refund", "pickup", "who", "order", "sold_out", "my_area"]),
  path: "/about",
});
