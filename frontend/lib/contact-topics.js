// @ts-check
/**
 * Module:   contact-topics
 * Purpose:  The one whitelist of contact-form topics, the address of the form,
 *           and the ?topic= reader that falls back to the default for anything
 *           else.
 * Does NOT: hold the labels — they live in messages/*.json under
 *           contact.topic_options.* (same keys).
 * Related:  backend/app/schemas/site.py CONTACT_TOPIC_LABELS (the owner of the
 *           keys and their order, read here from the generated
 *           server-constants.json; the backend prepends «נושא: <label>» to the
 *           stored message).
 * History:  MEH-1113 (whitelist + ?topic= prefill, on /about); MEH-2832 (moved
 *           here when /contact became the site's one contact form).
 */

import SHARED from "@/lib/server-constants.json";

// MEH-4118: "order" is the order page's «יש בעיה בהזמנה» → «כתבו לנו».
export const CONTACT_TOPICS = SHARED.contact_topics;
export const DEFAULT_CONTACT_TOPIC = "general";

/** The contact page, opened on a topic when one is given. `businessId`: whose
 * order it is about, kept with the message. @param {string} [topic] @param {string | null} [businessId] */
export const contactPageHref = (topic, businessId) => (topic ? `/contact?topic=${topic}${businessId ? `&business=${businessId}` : ""}` : "/contact");

/** A whitelisted topic, or the default — silently, for any other value. */
export function contactTopicFrom(value) {
  return CONTACT_TOPICS.includes(value) ? value : DEFAULT_CONTACT_TOPIC;
}
