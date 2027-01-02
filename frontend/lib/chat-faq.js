// @ts-check
/**
 * Module:   chat-faq
 * Purpose:  The questions and answers the site's assistant answers from: the
 *           ones /help and /help/cancel show, word for word, so a corrected
 *           answer reaches the assistant without anyone editing its prompt.
 * Touches:  nothing — pure function over lib/help-topics.js + messages.
 * Does NOT: hold copy, or write the file the backend reads
 *           (backend/app/data/chat_faq.json): __tests__/ChatFaqSync.test.js
 *           fails when that file differs from this output, and
 *           `WRITE_CHAT_KNOWLEDGE=1 npx vitest run __tests__/ChatFaqSync.test.js`
 *           rewrites it.
 * Related:  backend/app/services/chat_site_knowledge.py (faq_section) ·
 *           lib/chat-knowledge.js (the tools a business gets, the same way).
 * History:  Refs MEH-4467 (creation; Sapir 26/12/2026: «more things to give
 *           the assistant»).
 */
import { contactPageHref } from "./contact-topics";
import { businessHelp } from "./help-topics";
import { HUB_FAQ } from "./hub-faq";
import { SITE_PAGES } from "./site-pages";

/** @param {any} messages @param {string} path */
const textAt = (messages, path) => path.split(".").reduce((at, key) => at?.[key], messages);

const BAG = /סל(?:י)? הפתעה/;

/**
 * Left out: the page fills in the amounts of this answer. The assistant has the
 * whole price list instead, from the price page's own sentences
 * (buildChatPrices in chat-knowledge.js, tests/test_meh4821_chat_prices.py).
 */
export const FAQ_LEFT_OUT = Object.freeze(["business.cost"]);

/**
 * How to cancel, as /help/cancel says it, each button by the name its own
 * screen gives it.
 * @param {any} messages
 */
function cancelTopics(messages) {
  const copy = messages.help.cancel;
  const kinds = messages.home.whats_on.type;
  /** @param {string} title @param {string} body */
  const entry = (title, body) => ({ q: `${copy.meta_title}: ${title}`, a: body.replace(/<\/?link>/g, "") });
  // A row of the page is where, then which button; the chat says it in one line.
  /** @param {string} where @param {string} button */
  const row = (where, button) => `${where}, ${copy.press.replace("{button}", button)}.`;
  const cancelOrder = messages.order_status.cancel;
  return [
    { id: "cancel.order", ...entry(messages.my_orders.kind.order, `${copy.order_account_title}: ${row(copy.order_account_where, cancelOrder)} ${copy.order_guest_title}: ${row(copy.order_guest_where, cancelOrder)}`) },
    { id: "cancel.registration", ...entry(copy.registration_title, row(copy.registration_where, messages.registration.cancel.confirm)) },
    { id: "cancel.group_buy", ...entry(kinds.group_buy, row(copy.group_buy_where, messages.group_buys.detail.cancel_cta)) },
    { id: "cancel.rescue", ...entry(kinds.rescue, row(copy.rescue_where, messages.rescue.confirm.cancel)), flag: "rescue_bags" },
    { id: "cancel.other", ...entry(copy.other_title, copy.other_body), path: contactPageHref() },
  ];
}

/**
 * @param {any} messages the parsed messages/he.json
 * @returns {{ items: Array<{ id: string, q: string, a: string, path?: string, flag?: string }> }}
 */
export function buildChatFaq(messages) {
  const hubs = Object.entries(HUB_FAQ).flatMap(([hub, { namespace, keys }]) =>
    keys.map((key) => ({ id: `${hub}.${key}`, q: `${namespace}.items.${key}.q`, a: `${namespace}.items.${key}.a`, hub })),
  );
  const pages = new Map(businessHelp().flatMap((g) => g.topics).map((topic) => [topic.id, topic]));
  const written = [...hubs, ...pages.values()]
    .filter((topic) => !FAQ_LEFT_OUT.includes(topic.id))
    .map((topic) => {
      const a = textAt(messages, topic.a);
      const path = topic.id === "shoppers.my_area" ? "/recommend" : ("link" in topic ? topic.link?.href : undefined);
      return {
        id: topic.id,
        q: textAt(messages, topic.q),
        a,
        ...(path && SITE_PAGES[path] ? { path } : {}),
        // The bags are a pilot: said only while the visitor can reach them.
        ...(topic.id.startsWith("rescue.") || BAG.test(a) ? { flag: "rescue_bags" } : {}),
      };
    });
  return { items: [...written, ...cancelTopics(messages)] };
}
