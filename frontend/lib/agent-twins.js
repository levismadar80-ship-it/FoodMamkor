// @ts-check
/**
 * Module:   agent-twins
 * Purpose:  The Markdown twins that are not written page by page (MEH-2109,
 *           Ora `markdown-url-fallback`): /mcp.md from the docs page's own
 *           messages, one twin per page /llms.txt lists, and one per business.
 *           An agent that asks a page for Markdown gets the same facts the
 *           page shows, without the HTML shell.
 * Touches:  nothing — pure. The route (app/agent-md/[...path]/route.js)
 *           fetches the messages and the catalog.
 * Does NOT: decide who gets Markdown (lib/md-twins.js) or build the hand-made
 *           twins of /about, /map and /join/pricing (lib/page-md.js).
 * History:  MEH-2109 (creation, 09/12/2026).
 */
import { SITE_URL } from "@/lib/env";
import { producerPath } from "@/lib/producer-path";
import { CONTACT_EMAIL } from "@/lib/env.client";
import he from "../messages/he.json";
import en from "../messages/en.json";

const CATEGORY_NAMES = { he: he.category_names ?? {}, en: en.category_names ?? {} };

const join = (lines) => `${lines.join("\n").trim()}\n`;
const oneLine = (s) => String(s || "").replace(/\s+/g, " ").trim();
/** Owner-written text as plain Markdown text: no heading, quote or list of its own. */
const asText = (s) => oneLine(s).replace(/^([#>*+-]|\d+\.)/, "\\$1");

/** Message markup to Markdown: <code> becomes backticks, any other tag is dropped. */
function plain(text) {
  return String(text)
    .replace(/<code>(.*?)<\/code>/g, "`$1`")
    .replace(/<\/?[a-z]+>/g, "")
    // A nested tag ("<scr<b>ipt>") leaves a new one behind; no angle
    // bracket survives (CodeQL js/incomplete-multi-character-sanitization).
    .replace(/[<>]/g, "")
    .replace(/‏/g, "");
}

/** @param {"he" | "en"} locale @param {string} path */
function pageUrl(locale, path) {
  return locale === "he" ? `${SITE_URL}/${path}` : `${SITE_URL}/${locale}/${path}`;
}

/** The server address each section of /mcp names, shown after its text. */
const SECTION_URLS = {
  address: [`${SITE_URL}/api/mcp`],
  customers: [`${SITE_URL}/api/mcp/customer`],
  business: [`${SITE_URL}/api/mcp/owner`],
  contact: [`mailto:${CONTACT_EMAIL}`],
};

/**
 * /mcp.md: the MCP docs page, from the same `mcp_docs` messages it renders.
 * @param {{ heading: string, date_label: string, sections: Record<string, Record<string, string>> }} docs
 *   the raw `mcp_docs` messages of one locale
 * @param {"he" | "en"} locale
 */
export function buildMcpMd(docs, locale) {
  const lines = [`# ${docs.heading}`, "", docs.date_label, "", `- ${pageUrl(locale, "mcp")}`];
  for (const [id, section] of Object.entries(docs.sections)) {
    lines.push("", `## ${plain(section.title)}`, "");
    for (const [key, value] of Object.entries(section)) {
      if (key === "title") continue;
      if (!key.startsWith("item_")) lines.push(plain(value), "");
      else if (id === "tools") lines.push(`- \`${key.slice(5)}\`: ${plain(value)}`);
      else lines.push(`- ${plain(value)}`);
    }
    for (const url of SECTION_URLS[id] || []) lines.push("", `- ${url}`);
  }
  return join(lines);
}

/**
 * The twin of a page /llms.txt lists: its own line there, its URL, and for
 * the business list the businesses themselves.
 * @param {{ title: string, about: string }} page
 * @param {string} path the page path, e.g. "events"
 * @param {"he" | "en"} locale
 * @param {Array<object> | null} producers the catalog, for /producers only
 */
export function buildListedPageMd(page, path, locale, producers) {
  const lines = [`# ${page.title}`, "", page.about, "", `- ${pageUrl(locale, path)}`, `- ${SITE_URL}/llms.txt`];
  if (path === "producers" && producers) lines.push("", ...producers.map(businessRow).filter(Boolean));
  return join(lines);
}

/** @param {any} p */
function businessRow(p) {
  const path = producerPath(p);
  if (!p?.name || !path) return null;
  const what = [oneLine(p.short_description), oneLine(p.city)].filter(Boolean).join(" · ");
  return `- [${oneLine(p.name).replace(/[[\]]/g, "")}](${SITE_URL}${encodeURI(path)})${what ? `: ${what}` : ""}`;
}

/**
 * The twin of a business page: what /llms.txt says about it, and where an
 * agent reads the rest (the page, and get_business on the MCP server).
 * @param {any} p one approved business from the catalog
 * @param {"he" | "en"} locale
 */
export function buildBusinessMd(p, locale) {
  const path = encodeURI(producerPath(p) || "");
  const url = locale === "he" ? `${SITE_URL}${path}` : `${SITE_URL}/${locale}${path}`;
  const names = CATEGORY_NAMES[locale];
  const cats = (p.categories || []).map((c) => names[c?.slug]).filter(Boolean);
  return join([
    `# ${oneLine(p.name)}`,
    "",
    asText(p.short_description),
    "",
    ...[oneLine(p.city), cats.join(", ")].filter(Boolean).map((s) => `- ${s}`),
    `- ${url}`,
    `- MCP: \`get_business\` (slug \`${p.slug || p.id}\`) — ${SITE_URL}/api/mcp`,
  ]);
}

/**
 * The business a one-segment twin path names, by slug (case as the catalog
 * has it; Hebrew slugs arrive decoded).
 * @param {Array<any> | null} producers
 * @param {string} slug
 */
export function findBusiness(producers, slug) {
  const want = slug.toLowerCase();
  return (producers || []).find((p) => String(p?.slug || "").toLowerCase() === want) || null;
}
