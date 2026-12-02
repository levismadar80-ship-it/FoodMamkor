// @ts-check
/**
 * Module:   wa-greeting
 * Purpose:  The first line of every WhatsApp message a buyer opens from a
 *           business page («היי! הגעתי דרך מהמקור — {name}»), MEH-4147.
 * Does NOT: build the link (lib/contact-method.js does) or add the pickup
 *           point and date (components/HandoverChooser.jsx does).
 * History:  MEH-4147 (in PrimaryContactButton.jsx); moved here when the
 *           handover choice needed it without importing the button.
 */

/**
 * @param {(key: string, values?: Record<string, string>) => string} t root-namespace translator
 * @param {{ name?: string } | null | undefined} producer
 */
export function waGreeting(t, producer) {
  return t("contact_cta.wa_greeting", { name: producer?.name || "" });
}
