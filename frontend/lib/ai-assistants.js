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
 * The names as one phrase in the reader's language:
 * he «Claude,‏ ChatGPT,‏ Gemini ו-Perplexity», en "Claude, ChatGPT, Gemini and Perplexity".
 * @param {string} locale
 */
export function formatAiAssistants(locale) {
  return listFormat(locale, { style: "long", type: "conjunction" }).format(AI_ASSISTANTS);
}
