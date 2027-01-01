// @ts-check
/**
 * Module:   chat-knowledge
 * Purpose:  Builds what the AI assistant knows about the tools a business
 *           gets, from the same registry and words /join renders — so a tool
 *           added to the site reaches the assistant without anyone editing
 *           its prompt.
 * Touches:  nothing — pure function over lib/business-features.js + messages.
 *           The owner guides the same way (buildChatGuides), for the
 *           dashboard assistant.
 * Does NOT: write the files the backend reads (backend/app/data/
 *           chat_business_features.json, chat_guides.json): __tests__/ChatKnowledgeSync.test.js
 *           fails when one differs from this output, and
 *           `WRITE_CHAT_KNOWLEDGE=1 npx vitest run __tests__/ChatKnowledgeSync.test.js`
 *           rewrites them.
 * Related:  backend/app/services/chat_site_knowledge.py and owner_guides.py (read the files) ·
 *           backend/app/routers/chat.py (puts it in the prompt).
 * History:  20/11 — Sapir: the assistant's «why join» answer missed tools.
 *           26/12 — Sapir: does the assistant know what the guides say?
 */
import { IntlMessageFormat } from "intl-messageformat";
import { BUSINESS_FEATURES, BUSINESS_FEATURE_GROUPS } from "./business-features";
import { BUSINESS_GUIDES, guidePath } from "./owner-guides";
import { ORDERS_GUIDE_NUMBERS, ORDERS_GUIDE_PATH } from "./orders-guide";
import { GROUP_BUYS_GUIDE_PATH, RESCUE_GUIDE_PATH } from "./tool-guides";

/**
 * @param {any} messages the parsed messages/he.json
 * @returns {{ groups: Array<{ key: string, label: string, items: Array<{ id: string, label: string, flag?: string }> }> }}
 */
export function buildChatBusinessFeatures(messages) {
  const copy = messages.business_features;
  return {
    groups: BUSINESS_FEATURE_GROUPS.map((key) => ({
      key,
      label: copy.groups[key].label,
      items: BUSINESS_FEATURES.filter((f) => f.group === key && f.status === "live").map((f) => ({
        id: f.id,
        label: copy.items[f.id].label,
        // The backend reads its own switch for a flagged tool (chat.py).
        ...(f.flag ? { flag: f.id } : {}),
      })),
    })),
  };
}

// Words that belong to the page and not to the answer: picture descriptions,
// buttons, menu names.
const PAGE_ONLY = /(^|_)(alt|cta|label|see|link|line)$|^(h1|title|preview)$/;

/**
 * Page marks (`<b>`, `**`) out of a sentence. Until nothing changes: taking one
 * out can join the two sides into another (CodeQL js/incomplete-multi-character-sanitization).
 * @param {string} text
 * @returns {string}
 */
export function withoutMarks(text) {
  let left = text;
  let before;
  do {
    before = left;
    left = left.replace(/<\/?\w+>|\*\*/g, "");
  } while (left !== before);
  return left;
}

/**
 * Every sentence of a guide, in reading order. A sentence with a value the
 * page fills in from elsewhere is left out: a gap is better than a wrong number.
 * @param {any} node
 * @param {Record<string, string | number>} values
 * @returns {string[]}
 */
function sentences(node, values) {
  if (typeof node === "string") {
    const asked = [...node.matchAll(/\{(\w+)[,}]/g)].map(([, name]) => name);
    if (asked.some((name) => !(name in values))) return [];
    // The formatter also reads a plural, «{noShowLimit, plural, …}» (MEH-4821).
    /** @type {IntlMessageFormat<Record<string, string | number>>} */
    const message = new IntlMessageFormat(node, "he", undefined, { ignoreTag: true });
    return [withoutMarks(String(message.format(values)))];
  }
  return Object.entries(node).flatMap(([key, value]) =>
    typeof value === "string" && PAGE_ONLY.test(key) && !/_title$/.test(key) ? [] : sentences(value, values));
}

/**
 * What each owner guide says, for the dashboard assistant's `read_guide` tool.
 * @param {any} messages the parsed messages/he.json
 * @returns {{ guides: { key: string, path: string, title: string, text: string, flag?: string }[] }}
 */
export function buildChatGuides(messages) {
  const articles = BUSINESS_GUIDES.map((g) => {
    const copy = messages.guides[g.nsKey];
    return { key: g.nsKey, path: guidePath(g.slug), title: copy.title, text: sentences(copy, {}).join("\n") };
  });
  const tool = (/** @type {string} */ key, /** @type {string} */ path, values = {}) => {
    const copy = messages[`${key}_guide`];
    return { key, path, title: copy.h1, text: sentences(copy, values).join("\n") };
  };
  return {
    guides: [
      ...articles,
      tool("orders", ORDERS_GUIDE_PATH, ORDERS_GUIDE_NUMBERS),
      tool("group_buys", GROUP_BUYS_GUIDE_PATH),
      { ...tool("rescue", RESCUE_GUIDE_PATH), flag: "rescue_bags" },
    ],
  };
}
