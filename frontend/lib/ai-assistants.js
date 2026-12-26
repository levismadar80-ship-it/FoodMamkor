// @ts-check
/**
 * Module:   ai-assistants
 * Purpose:  The AI assistants a customer can connect to her Mehamakor account,
 *           as one list the site reads (the /mcp page title, MEH-2109).
 *           A new assistant appears on the site once its name is added to
 *           ai-assistants.json, with no copy change.
 * Does NOT: decide who may connect. The backend allowlist does
 *           (backend/app/services/oauth_clients.py REDIRECT_URIS);
 *           tests/test_meh2109_ai_assistants_list.py fails when the two differ.
 * History:  MEH-2109 (creation, 09/12/2026: Sapir, «שזה לא יהיה hardcoded»).
 */
import names from "./ai-assistants.json";
import { listFormat } from "./intl-cache";

/** @type {readonly string[]} */
export const AI_ASSISTANTS = Object.freeze([...names]);

/**
 * MEH-3200 (Sapir 21/12/2026, «למה הכפתורים לא פשוט נוצרים מהרשימה»): where
 * each assistant adds a server. None publishes a one-click install link
 * (checked 21/12: claude.com/docs/connectors/custom/add-unlisted, OpenAI's
 * developer-mode guide), so /mcp opens this screen and copies the address.
 * An assistant with no entry gets no button and keeps the paste steps.
 * Keyed by name in ai-assistants.json; a name removed there loses its button.
 * @type {Readonly<Record<string, string>>}
 */
export const CONNECTORS_SCREEN = Object.freeze({
  Claude: "https://claude.ai/customize/connectors",
  ChatGPT: "https://chatgpt.com/plugins",
});

/**
 * The assistants in list order that have a connectors screen to open.
 * @returns {{ name: string, href: string }[]}
 */
export function assistantsWithScreen() {
  return AI_ASSISTANTS.filter((name) => CONNECTORS_SCREEN[name]).map((name) => ({ name, href: CONNECTORS_SCREEN[name] }));
}

/**
 * The names as one phrase in the reader's language:
 * he «Claude, ‏ChatGPT, ‏Gemini, ‏Perplexity ו-Antigravity», en "Claude, ChatGPT, Gemini, Perplexity, and Antigravity".
 * @param {string} locale
 */
export function formatAiAssistants(locale) {
  const text = listFormat(locale, { style: "long", type: "conjunction" }).format(AI_ASSISTANTS);
  // In Hebrew the Latin names and their commas form one LTR run, so «Claude,
  // ChatGPT, Gemini» would read Gemini first. A right-to-left mark after each
  // comma breaks the run (the same ‏ the copy uses, e.g. «Claude, ‏ChatGPT»).
  return locale === "he" ? text.replaceAll(", ", ", \u200F") : text;
}
