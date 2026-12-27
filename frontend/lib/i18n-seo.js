// @ts-check
/**
 * Shared i18n SEO helpers — MEH-476 PR 3b2.
 *
 * Why this file exists:
 *   PR 3b1 inlined hreflang + canonical helpers in app/[locale]/about/page.js
 *   and app/[locale]/layout.js. PR 3b2 propagates the pattern to ~16 more
 *   public routes — extracting here gives a single source of truth instead
 *   of 16+ duplicate copies (MEH-271 smell #2 — "remember to update X when
 *   you change Y").
 *
 * Why a new file rather than extending lib/seo.js:
 *   lib/seo.js owns producer-specific helpers (buildTitle, buildJsonLd,
 *   buildProducerMetadata) that are HE-only by design. Mixing locale-aware
 *   alternates helpers with HE-only content helpers would muddy the
 *   responsibility boundary. lib/seo.js stays HE-only content helpers;
 *   lib/i18n-seo.js owns locale-aware URL + alternates helpers.
 *
 * MEH-4467: each language's codes come from i18n/languages.js, so a new
 * language needs no line here.
 */

import { SITE_URL } from "./env";
import { brandNameFor } from "./constants";
import { routing } from "@/i18n/routing";
import { LANGUAGES, LOCALES } from "../i18n/languages";

// MEH-476 PR 1 + 3b2: hreflang codes emitted to Google. "he-IL" geo-targets
// the Israeli audience (mehamakor.online is IL-only); routing locale codes
// ("he", "en") stay unchanged in middleware + URL building.
/** @type {Record<string, string>} */
export const HREFLANG_CODES = Object.fromEntries(LOCALES.map((l) => [l, LANGUAGES[l].hreflang]));

// MEH-476 PR 3a + 3b2: OG locale codes per Facebook's spec (underscored region).
/** @type {Record<string, string>} */
export const OG_LOCALE = Object.fromEntries(LOCALES.map((l) => [l, LANGUAGES[l].ogLocale]));
export const OG_ALTERNATE_LOCALES = Object.values(OG_LOCALE);

/**
 * Build a fully-qualified URL for a given path under a locale.
 * localePrefix is "as-needed": defaultLocale (he) has no prefix; others get
 * /<locale>. "/" is normalized to "" so the home URL has no trailing slash
 * (SITE_URL for HE, SITE_URL/en for EN).
 */
export function urlForLocalePath(path, locale) {
  const base = locale === routing.defaultLocale ? SITE_URL : `${SITE_URL}/${locale}`;
  const normalized = path === "/" ? "" : path;
  return `${base}${normalized}`;
}

/**
 * MEH-3638: metadata for a page whose MAIN content is user-written Hebrew
 * (a business, recipe, event, organizer, experience, group buy). The /en
 * version of such a page translates only the chrome around it, and Google's
 * multilingual guide treats a template-only translation as a duplicate of the
 * original. So until real translated content exists (MEH-3637):
 *   - no hreflang pair — the two URLs are not two languages of one page;
 *   - canonical stays self-referencing;
 *   - /en gets `noindex, follow` (links on it still count).
 * The Hebrew page is unchanged apart from the dropped `en` alternate.
 *
 * Returns `{ alternates, robots? }` — spread it into the metadata object
 * BEFORE any stricter robots of the page's own (a 404 or a test business
 * stays `index: false, follow: false`).
 */
export const UNTRANSLATED_ROBOTS = Object.freeze({ index: false, follow: true });

export function buildUntranslatedEntityMeta(path, currentLocale) {
  const meta = { alternates: { canonical: urlForLocalePath(path, currentLocale) } };
  if (currentLocale !== routing.defaultLocale) meta.robots = { ...UNTRANSLATED_ROBOTS };
  return meta;
}

/**
 * Build the alternates object for Next.js Metadata API.
 *   { canonical: <self-referencing URL>,
 *     languages: { 'he-IL': <HE URL>, 'en': <EN URL>, 'x-default': <HE URL> } }
 *
 * x-default → defaultLocale (HE) per MEH-366 Q1 decision: Israeli audience
 * is the primary market.
 */
export function buildAlternates(path, currentLocale) {
  const languages = Object.fromEntries(
    routing.locales.map((l) => [HREFLANG_CODES[l], urlForLocalePath(path, l)]),
  );
  languages["x-default"] = urlForLocalePath(path, routing.defaultLocale);
  return {
    canonical: urlForLocalePath(path, currentLocale),
    languages,
  };
}

/**
 * Build a dynamic entity title — D1 format approved 2026-05-20:
 *   HE: "{name} | מהמקור"
 *   EN: "{name} | Mehamakor"
 * Falls back to brand name alone when entityName is missing (404, API down).
 */
export function buildEntityTitle(entityName, locale) {
  const brand = brandNameFor(locale);
  if (!entityName) return brand;
  return `${entityName} | ${brand}`;
}
