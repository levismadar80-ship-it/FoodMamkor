// @ts-check
/**
 * Module:   ai-assistants
 * Purpose:  The AI assistants a customer can connect to her Mehamakor account,
 *           as one list the site reads (the /mcp connect chips, MEH-2109).
 *           A new assistant appears on the site once its name is added to
 *           ai-assistants.json, with no copy change.
 * Does NOT: decide who may connect. The backend allowlist does
 *           (backend/app/services/oauth_clients.py REDIRECT_URIS);
 *           tests/test_meh2109_ai_assistants_list.py fails when the two differ.
 * History:  MEH-2109 (creation, 09/12/2026: Sapir, «שזה לא יהיה hardcoded»).
 *           26/12/2026: the /mcp title says «עוזרי AI» instead of the names
 *           (Sapir), so the joined-phrase formatter went with it.
 */
import names from "./ai-assistants.json";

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
 * An assistant that opens its "add connector" window with the name and the
 * address already in it, so nothing is copied. Claude documents this link
 * (claude.com/docs/connectors/building/directory-vs-custom, «Custom connector
 * install link», checked 1/1/2027): the reader sees the values and confirms.
 * Screen review 1/1/2027 (Sapir: "לחבר את קלוד בצורה יותר חכמה").
 * @type {Readonly<Record<string, (url: string, name: string) => string>>}
 */
export const PREFILL_LINK = Object.freeze({
  Claude: (url, name) =>
    `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(name)}&connectorUrl=${encodeURIComponent(url)}`,
});

/**
 * The assistants in list order that have a connectors screen to open.
 * @returns {{ name: string, href: string }[]}
 */
export function assistantsWithScreen() {
  return AI_ASSISTANTS.filter((name) => CONNECTORS_SCREEN[name]).map((name) => ({ name, href: CONNECTORS_SCREEN[name] }));
}
