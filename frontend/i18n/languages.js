// @ts-check
/**
 * Module:   languages
 * Purpose:  The one list of the site's languages, with everything the code
 *           needs to know about each. Code asks this table; it never asks «is
 *           it English?» (eslint language-table/no-two-languages).
 * Does NOT: hold the page texts (messages/<code>.json), translate, or pick a
 *           visitor's language: next-intl does, from the address.
 *
 * To add a language:
 *   1. messages/<code>.json, and its line in i18n/messages.js.
 *   2. One entry below.
 * __tests__/AddALanguage.test.jsx does this with a made-up one, and names the
 * files that cannot read this table (docs/NEW_COUNTRY_CHECKLIST.md 3.1).
 * Emails and WhatsApp: docs/features/email.md.
 *
 * Related:  i18n/routing.js (the addresses), lib/i18n-seo.js, lib/format-date.js
 * History:  MEH-4467 (creation; Sapir, 27/12/2026).
 */
// Relative, not @/: lib/format-date.js is loaded in plain node by its test.
import { MARKET } from "../lib/site-region.js";

/**
 * @typedef {object} Language
 * @property {string} name in its own script, as the language switch shows it
 * @property {string} readHere in its own script: what LanguageOffer.jsx says to a reader of it
 * @property {string} hide in its own script: the name of that line's X
 * @property {"rtl" | "ltr"} dir
 * @property {string} dateTag Intl tag for dates with the month in words, and for schema.org
 * @property {string} digitsTag Intl tag for dates in digits: day first, as Israel reads them
 * @property {string} hreflang what Google is told
 * @property {string} ogLocale what Facebook is told
 * @property {"he" | "en"} closest whose place names, map drawing, calendar and
 *   assistant this language uses. A new language says "en" until it has its own.
 * @property {string} ogImage the site's preview picture. Never the .png beside
 *   it: 1.26 MB, and WhatsApp drops a preview that heavy (MEH-2827).
 * @property {string} manifest the installed app's name and start page
 */

/** @typedef {"he" | "en"} Locale */

/** @type {Record<Locale, Language>} */
export const LANGUAGES = {
  he: {
    name: "עברית",
    readHere: "לצפייה בעמוד בעברית",
    hide: "הסתרה",
    dir: "rtl",
    dateTag: MARKET.locale,
    digitsTag: MARKET.locale,
    hreflang: "he-IL",
    ogLocale: "he_IL",
    closest: "he",
    ogImage: "/og-image.jpg",
    manifest: "/manifest.json",
  },
  en: {
    name: "English",
    readHere: "View this page in English",
    hide: "Hide",
    dir: "ltr",
    dateTag: "en-US",
    // en-US printed 09/03/2026 for 9 March, which a reader here takes for 3 September.
    digitsTag: "en-GB",
    hreflang: "en",
    ogLocale: "en_US",
    closest: "en",
    ogImage: "/og-image-en.jpg",
    manifest: "/manifest-en.json",
  },
};

/** The site's own language: its addresses carry no prefix. @type {Locale} */
export const DEFAULT_LOCALE = "he";

export const LOCALES = /** @type {Locale[]} */ (Object.keys(LANGUAGES));

/** @param {unknown} code @returns {code is Locale} */
export const isLocale = (code) => typeof code === "string" && Object.hasOwn(LANGUAGES, code);

/** The code when the site has it, else the site's own language. @param {unknown} code @returns {Locale} */
export const knownLocale = (code) => (isLocale(code) ? code : DEFAULT_LOCALE);

/** @param {unknown} code */
export const languageOf = (code) => LANGUAGES[knownLocale(code)];

/** Is the page in the site's own language, where a stored Hebrew name needs no translation? @param {unknown} code */
export const isDefaultLocale = (code) => knownLocale(code) === DEFAULT_LOCALE;

/** The languages whose addresses start with their code, for a pattern in an inline script or a file. */
export const PREFIXED_LOCALES = LOCALES.filter((code) => !isDefaultLocale(code));

/** What an address in this language starts with: "" or "/en". @param {unknown} code */
export const localePrefix = (code) => (isDefaultLocale(code) ? "" : `/${knownLocale(code)}`);

/**
 * An address taken apart: "/en/map" is English and "/map". "/he/map" is read
 * too, with no prefix to put back.
 * @param {string} pathname with or without a query
 */
export function splitLocale(pathname) {
  const first = /^\/([^/?#]*)/.exec(pathname)?.[1];
  if (!isLocale(first)) return { locale: DEFAULT_LOCALE, prefix: "", bare: pathname || "/" };
  const rest = pathname.slice(first.length + 1);
  return { locale: first, prefix: localePrefix(first), bare: rest.startsWith("/") ? rest : `/${rest}` };
}
