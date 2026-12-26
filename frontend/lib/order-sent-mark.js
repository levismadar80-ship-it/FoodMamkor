// @ts-check
/**
 * Module:   order-sent-mark
 * Purpose:  One note from the form that sent an order to the order page that
 *           opens next: «this one was sent just now». The page plays the
 *           flower once for it. Opening the same order again, from a link or
 *           «ההזמנות שלי», plays nothing.
 * Does NOT: outlive the page (a reload forgets it), or keep the secret token
 *           that the address carries after its #.
 * Related:  components/public/OrderSheet.jsx, CustomRequestSheet.jsx,
 *           app/[locale]/order/[id]/OrderStatusClient.jsx, lib/save-bloom.js
 * History:  Sapir 23/12/2026, thread «Improve site design by Emil's skill».
 */

let sentPath = "";

/** @param {string} href the order page's address, as the router gets it */
export function markOrderSent(href) {
  sentPath = href.split("#")[0];
}

/** True once, for the order that was just sent. @param {string} orderId */
export function takeOrderSent(orderId) {
  const mine = Boolean(sentPath) && sentPath.includes(orderId);
  sentPath = "";
  return mine;
}
