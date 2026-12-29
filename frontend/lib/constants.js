// @ts-check
import { isDefaultLocale } from "../i18n/languages.js";

export const BRAND_NAME = "מהמקור";

// MEH-476 PR Wave 6: outbound surface variant (sitemap slugs, Latin-script
// share text, EN-locale page titles). Q6 hybrid rule: UI chrome → BRAND_NAME;
// outbound prose / non-Hebrew metadata → BRAND_NAME_LATIN. Defined here so
// the two forms stay locked-step if a rebrand ever happens.
// MEH-4253: one exception in UI chrome — the footer © line reads
// «מהמקור · Mehamakor» (Sapir 03/12) so the Latin name Google keys on is
// visible text, not only JSON-LD alternateName.
// MEH-4380: a second one — the logo lockup (components/brand/LogoLockup.jsx)
// and the footer brand name show BRAND_NAME_LATIN on /en (Sapir 06/12).
export const BRAND_NAME_LATIN = "Mehamakor";

// MEH-2192: the site's canonical one-line description. Lived as a private
// `SITE_DESCRIPTION` const inside app/[locale]/layout.js, where it fed the
// <meta name="description">, the OG card and the Twitter card. The
// Organization JSON-LD node needs the SAME sentence — an entity description
// that disagrees with the page's own meta description is exactly the
// inconsistency E-E-A-T/GEO tooling reads as a weak signal.
//
// Moved rather than copied, deliberately: two owners for one sentence is the
// drift shape workflow.md calls Smell #1, and copy is the kind of string that
// gets edited in one place and forgotten in the other. layout.js now imports
// it from here.
//
// MEH-2364 (26/10): now the ADR-011 locked tagline, verbatim, on the footer,
// meta and OG surfaces (__tests__/adr011-tagline.test.js ties all of them to
// the ADR). Changing it needs a new ADR superseding ADR-011, not a copy edit.
// MEH-3424 / ADR-043: the ONE sentence that says what the site is, on every
// surface that describes it in a line: <meta name="description">, og/twitter
// description, the Organization JSON-LD `description` and /llms.txt (lib/llms-txt.js).
// Approved verbatim by Sapir on 22/12/2026 (ADR-047; the first wording was
// of 18/11/2026). It replaced the ADR-011
// tagline here, which speaks to business owners and was read by ChatGPT as
// the site's self-description (ADR-041). The tagline stays on the footer.
export const SITE_DESCRIPTION =
  "במהמקור מוצאים אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק.";

// MEH-2192: the brand sentence (the home hero subheading). Since MEH-3424 /
// ADR-043 it is the Organization JSON-LD `slogan`, no longer its
// `description` or the llms.txt summary — those carry SITE_DESCRIPTION above.
// Rule-22 approved verbatim by Sapir on MEH-2192 (06/09).
// MEH-2313 (25/10): «קטנים שבדקנו» → «מקומיים שבחרנו», approved verbatim.
export const CANONICAL_SENTENCE =
  "אוכל מבתי עסק מקומיים שבחרנו, קרוב לבית, בלי לחפש שעות.";

// MEH-2192 · MEH-2109: the Organization `sameAs` comes from the one list of
// Mehamakor's own profiles, lib/brand-profiles.js.
export { BRAND_SAME_AS } from "./brand-profiles";

// MEH-3323: the founders, one place. Sapir is the only founder (her
// correction of 22/12, MEH-4779, replaces the two names of 15/11) — every surface that names a founder reads from here or from copy
// that organization-jsonld.test.js pins to it. Not read from he.json at
// runtime: seo.js is imported by server metadata paths and must stay free of
// the messages bundle.
export const FOUNDERS = Object.freeze([
  Object.freeze({ name: "ספיר שנפ" }),
]);

// MEH-4380: the site name a page announces about itself (og:site_name, the
// home-screen title) follows the page's language — «Mehamakor» on /en
// (Sapir 07/12/2026; supersedes the Q6 "siteName stays Hebrew" rule).
/** @param {string} locale */
export function brandNameFor(locale) {
  return isDefaultLocale(locale) ? BRAND_NAME : BRAND_NAME_LATIN;
}
