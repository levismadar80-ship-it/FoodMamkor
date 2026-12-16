// @ts-check
/**
 * Module:   page-md
 * Purpose:  The Markdown twins of content pages (/about.md, /en/about.md,
 *           /map.md, /join/pricing.md …) and the Markdown 404 for any other
 *           `.md` path, so an AI agent that asks for a page's `.md` gets text
 *           and not an HTML app shell (MEH-2109, Ora `markdown-url-fallback`).
 * Touches:  nothing — pure. The route (app/agent-md/[...path]/route.js) passes
 *           the translators.
 * Does NOT: hold a word. Every line is a message the page itself renders
 *           (`about.consumer.*`, `seo.map.*`, `errors.not_found.*`,
 *           `pricing.page.*`), so a twin cannot say something its page does not.
 * Related:  lib/pricing-md.js · app/index.md · next.config.js rewrites().
 * History:  MEH-2109 (creation).
 */
import { SITE_URL } from "@/lib/env";
import { pageUpdated } from "./page-dates";

/** @typedef {(key: string, values?: Record<string, string>) => string} T */

const BENEFITS = ["local", "trust", "community"];
const VALUES = ["transparency", "proximity", "quality", "safety"];

/**
 * @param {"he" | "en"} locale
 * @param {string} path a page path without locale or leading slash
 */
export function pageUrl(locale, path) {
  return `${SITE_URL}${locale === "he" ? "" : `/${locale}`}/${path}`;
}

/** @param {string[]} lines */
export const join = (lines) => `${lines.join("\n").trim()}\n`;

/**
 * /about.md: the page's story and criteria, in the page's order (not its
 * comparison table, process section or badge list).
 * @param {T} t a translator for `about.consumer`
 * @param {T} tAbout a translator for `about`
 * @param {"he" | "en"} locale
 */
export function buildAboutMd(t, tAbout, locale) {
  const story = ["p1", "p2", "p3", "p4", "p5", "p6"].map((k) => t(`story.${k}`));
  return join([
    `# ${t("hero.heading")}`,
    "",
    t("hero.subheading"),
    "",
    `## ${t("story.greeting")}`,
    "",
    ...story.flatMap((p) => [p, ""]),
    `${tAbout("signature.name")}, ${tAbout("signature.role")}`,
    "",
    `## ${t("benefits.heading")}`,
    "",
    ...BENEFITS.map((k) => `- **${t(`benefits.${k}.title`)}**: ${t(`benefits.${k}.body`)}`),
    "",
    `## ${t("values.heading")}`,
    "",
    t("values.intro"),
    "",
    ...VALUES.map((k) => `- **${t(`values.${k}.title`)}**: ${t(`values.${k}.body`)}`),
    "",
    `## ${t("verification.heading")}`,
    "",
    t("verification.body_1"),
    "",
    t("verification.body_2"),
    "",
    `## ${t("editors_pick.heading")}`,
    "",
    t("editors_pick.body_1"),
    "",
    t("editors_pick.list_lead"),
    "",
    `- ${t("editors_pick.item_1")}`,
    `- ${t("editors_pick.item_2")}`,
    "",
    `## ${t("community_leader.heading")}`,
    "",
    t("community_leader.body_1"),
    "",
    t("community_leader.body_2"),
    "",
    `## ${t("logo.heading")}`,
    "",
    t("logo.body1"),
    "",
    t("logo.body2"),
    "",
    t("logo.closing"),
    "",
    `## ${t("contact.heading")}`,
    "",
    `${t("contact.subtitle")} ${pageUrl(locale, "contact")}`,
    "",
    tAbout("updated_at", { date: pageUpdated("about", locale) }),
  ]);
}

/**
 * /map.md: the map is an interactive page; its twin says what it is and where
 * an agent reads the same businesses as data.
 * @param {T} t a translator for `seo.map`
 * @param {"he" | "en"} locale
 */
export function buildMapMd(t, locale) {
  return join([
    `# ${t("title")}`,
    "",
    t("description"),
    "",
    `- ${pageUrl(locale, "map")}`,
    `- ${SITE_URL}/llms.txt`,
    `- ${SITE_URL}/openapi.json`,
    `- ${SITE_URL}/.well-known/mcp/server-card.json`,
  ]);
}

/**
 * The body of a 404 for a `.md` path that has no twin.
 * @param {T} t a translator for `errors.not_found`
 * @param {"he" | "en"} locale
 */
export function buildNotFoundMd(t, locale) {
  return join([
    `# ${t("heading")}`,
    "",
    t("message"),
    "",
    `- [${t("home")}](${locale === "he" ? SITE_URL : `${SITE_URL}/${locale}`})`,
    `- [${t("discover")}](${pageUrl(locale, "map")})`,
    `- ${SITE_URL}/llms.txt`,
  ]);
}

/**
 * Splits a twin path ("en/about") into its locale and page path.
 * @param {string[]} segs the path segments after /agent-md
 * @returns {{ locale: "he" | "en", path: string }}
 */
export function parseMdPath(segs) {
  // Next has already decoded the catch-all params; decoding again could throw
  // on a literal `%` and answer 500.
  const parts = segs.filter(Boolean);
  if (parts[0] === "en" || parts[0] === "he") {
    return { locale: parts[0], path: parts.slice(1).join("/") };
  }
  return { locale: "he", path: parts.join("/") };
}
