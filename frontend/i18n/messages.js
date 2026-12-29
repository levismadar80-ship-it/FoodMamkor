// @ts-check
/**
 * Module:   i18n/messages
 * Purpose:  The texts of every language at once, for server code that writes
 *           in a language other than the request's (page titles, the .md twins).
 * Does NOT: belong in a browser bundle: it is every sentence of the site, in
 *           every language. A page reads its texts through next-intl.
 * Related:  i18n/languages.js (the list), i18n/request.js (one page's texts)
 * History:  MEH-4467 (creation)
 */
import he from "../messages/he.json";
import en from "../messages/en.json";

/** @type {Record<import("./languages").Locale, any>} */
export const MESSAGES = { he, en };
