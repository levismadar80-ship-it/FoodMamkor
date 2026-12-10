// @ts-check
/**
 * Module:   whatsapp-greeting
 * Purpose:  MEH-4573 — the greeting a business pastes into WhatsApp Business
 *           («הודעת פתיחה» / «הודעת היעדרות»), so every customer who writes
 *           to it gets the order link on the site at once.
 * Touches:  nothing: a pure text builder.
 * Does NOT: send anything, or reach WhatsApp. The owner pastes it herself.
 * Related:  components/dashboard/orders/WhatsAppGreetingCard.jsx (the card),
 *           lib/weekly-menu-share.js (the same kind of ready message)
 * History:  MEH-4573 (creation, 10/12/2026; idea from ntor's WhatsApp reply)
 */

/** Where an order came from, read by MEH-4575; harmless before it ships. */
export const GREETING_SOURCE = "wa";

/**
 * @param {string} pageUrl the business page, absolute, no query
 * @returns {string}
 */
export function greetingLink(pageUrl) {
  return `${pageUrl}?src=${GREETING_SOURCE}`;
}

/**
 * @param {{ name: string, pageUrl: string, t: (key: string, values?: Record<string, string>) => string }} args
 * @returns {string}
 */
export function greetingText({ name, pageUrl, t }) {
  return t("message", { name, url: greetingLink(pageUrl) });
}
