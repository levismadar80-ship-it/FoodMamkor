// @ts-check
/**
 * Module:   customer-message-steps
 * Purpose:  Groups the messages a customer gets about an order into the steps
 *           of the order, in the order they happen, so «מה הלקוחות מקבלים»
 *           reads as a timeline: the WhatsApp and the email of one moment sit
 *           in one step.
 * Does NOT: fetch (lib/order-customers.js loadCustomerMessages) or render
 *           (components/dashboard/orders/OrderCustomerMessagesCard.jsx).
 * Related:  backend/app/services/product_order_customer_messages.py (the kinds)
 * History:  MEH-4034 (timeline, 04/12/2026; Shopify groups by order stage)
 */

/** @typedef {import("@/lib/order-customers").CustomerMessage} CustomerMessage */
/** @typedef {{ key: string, side: boolean, messages: CustomerMessage[] }} MessageStep */

// The main path, then the steps that happen only sometimes («רק אם זה קורה»).
// Each step lists the kinds the server sends at that moment.
const MESSAGE_STEPS = [
  { key: "received", side: false, kinds: ["received"] },
  { key: "confirmed", side: false, kinds: ["confirmed", "confirmed_email"] },
  { key: "day_before", side: false, kinds: ["day_before"] },
  { key: "ready", side: false, kinds: ["ready", "ready_email"] },
  { key: "shipped", side: false, kinds: ["shipped"] }, // MEH-4467: a business that sends parcels
  { key: "review_request", side: false, kinds: ["review_request"] },
  { key: "day_of", side: true, kinds: ["day_of"] }, // MEH-4772
  { key: "change_proposed", side: true, kinds: ["change_proposed"] },
  { key: "changed", side: true, kinds: ["late", "items_removed", "edited", "change_answered"] }, // MEH-4467
  { key: "closed", side: true, kinds: ["closed", "closed_email"] },
];

/**
 * The steps that have at least one message, WhatsApp before email inside a
 * step. A kind no step names is dropped: a new kind the server sends needs a
 * step here (the card test's list of kinds is written by hand, not read from
 * the server).
 * @param {CustomerMessage[]} messages
 * @returns {MessageStep[]}
 */
export function groupCustomerMessages(messages) {
  return MESSAGE_STEPS.map((step) => ({
    key: step.key,
    side: step.side,
    messages: step.kinds.flatMap((kind) => messages.filter((m) => m.kind === kind)),
  })).filter((step) => step.messages.length > 0);
}
