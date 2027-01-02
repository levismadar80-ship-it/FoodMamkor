// @ts-check
/**
 * Module:   site-chat-prompts
 * Purpose:  The three questions the site-wide assistant offers, by the page
 *           the visitor is on (Sapir 26/12). Before: the same six everywhere,
 *           so the group-buy page offered «איך נרשמים כבית עסק?» first.
 * Rule:     every question here is one the assistant's knowledge answers
 *           (backend/app/routers/chat.py SYSTEM_PROMPT, data/chat_answers.json, data/chat_faq.json);
 *           __tests__/SiteChatPrompts.test.js compares the words.
 * Does NOT: phrase anything (messages, sitePromptKey) or serve a business page
 *           (lib/business-chat-prompts.js builds those from the page's data).
 */

/** Everywhere no rule below matches, the home page included. */
const DEFAULT = Object.freeze(["register", "find_nearby", "is_free"]);

const LOOKING = ["order", "delivery", "badges"];
const JOINING = ["business_cost", "register", "approval_time"];

/** First match wins. A path matches itself and what is under it. */
const BY_PAGE = /** @type {const} */ ([
  [["/producers", "/categories", "/map"], LOOKING],
  [["/favorites"], ["save", "order", "delivery"]],
  [["/events"], ["experiences", "save", "find_nearby"]],
  [["/experiences"], ["events", "save", "find_nearby"]],
  [["/group-buys", "/my-group-buys"], ["group_buy", "save", "find_nearby"]],
  [["/cart", "/my-orders", "/order"], ["order", "contact", "report"]],
  [["/join", "/register/producer", "/about/for-businesses"], JOINING],
]);

/** @type {readonly string[]} every id a page can offer */
export const SITE_PROMPT_IDS = Object.freeze([...new Set([...DEFAULT, ...BY_PAGE.flatMap(([, ids]) => ids)])]);

/** The full message key of a question. «איך מזמינים?» is already on the
 * business page, so it is read from there and not copied. @param {string} id */
export const sitePromptKey = (id) => (id === "order" ? "whatsapp.question_chips.ordering_q" : `chat.prompts.${id}`);

/**
 * @param {string | null | undefined} pathname locale-stripped
 * @returns {readonly string[]} three ids
 */
export function siteChatPrompts(pathname) {
  const path = pathname || "/";
  const hit = BY_PAGE.find(([pages]) => pages.some((page) => path === page || path.startsWith(`${page}/`)));
  return hit ? hit[1] : DEFAULT;
}
