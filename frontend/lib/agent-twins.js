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
 * History:  MEH-2109 (creation, 09/12/2026); MEH-4735 (a business twin carries
 *           the page's facts, lib/business-twin-facts.js).
 */
import { SITE_URL } from "@/lib/env";
import { producerPath } from "@/lib/producer-path";
import { join, pageUrl } from "@/lib/page-md";
import { oneLine } from "@/lib/llms-txt";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { AI_ASSISTANTS, CONNECTORS_SCREEN, formatAiAssistants } from "./ai-assistants";
import { businessSections, contactLines, twinStatusLine } from "./business-twin-facts";

const CATEGORY_NAMES = { he: he.category_names ?? {}, en: en.category_names ?? {} };

/** Owner-written text as plain Markdown text: no heading, quote or list of its own. */
const asText = (s) => oneLine(s).replace(/^([#>*+-]|\d+\.)/, "\\$1");

/**
 * Message markup to Markdown: <code> and </code> become backticks, any other
 * tag is dropped, and no angle bracket survives. A character scan, not a tag
 * regex, so a nested tag ("<scr<b>ipt>") cannot reassemble (CodeQL
 * js/incomplete-multi-character-sanitization).
 */
function plain(text) {
  const src = String(text);
  let out = "";
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "<") {
      const close = src.indexOf(">", i + 1);
      const next = src.indexOf("<", i + 1);
      const tag = close === -1 ? "" : src.slice(i + 1, close);
      // Only a bare tag name is a tag; "a < b and c > d" keeps its words.
      if (close !== -1 && (next === -1 || close < next) && /^\/?[a-z]+$/.test(tag)) {
        if (tag === "code" || tag === "/code") out += "`";
        i = close + 1;
        continue;
      }
      i += 1;
      continue;
    }
    if (ch !== ">" && ch !== "\u200F") out += ch;
    i += 1;
  }
  return out;
}

/**
 * The address each section of /mcp names, shown after its text. The contact
 * section links the site's contact page in the twin's own language (Sapir
 * 11/12, was a mailto).
 * @type {Record<string, (locale: "he" | "en") => string[]>}
 */
const SECTION_URLS = {
  customers: () => [`${SITE_URL}/api/mcp/customer`],
  business: () => [`${SITE_URL}/api/mcp/owner`],
  contact: (locale) => [pageUrl(locale, "contact")],
};

/** The steps of an assistant that has its own; the rest share `item_custom`. */
const OWN_STEPS = { Claude: ["item_claude"], ChatGPT: ["item_chatgpt_settings", "item_chatgpt"], Antigravity: ["item_antigravity"] };

/**
 * «How to connect» as lines: on the page each step sits under an assistant's
 * chip, so here each one carries the assistant's name.
 * @param {Record<string, string>} section
 * @param {string} otherApp the page's word for «another app»
 */
function connectLines(section, otherApp) {
  const custom = AI_ASSISTANTS.filter((name) => !(name in OWN_STEPS));
  /** @type {[string, string[]][]} */
  const steps = [...Object.entries(OWN_STEPS), [custom.join(", "), ["item_custom"]], [otherApp, ["item_other"]]];
  return [
    `${plain(section.copy)} ${SITE_URL}/api/mcp`,
    "",
    ...steps.map(([name, keys]) => {
      const screen = CONNECTORS_SCREEN[name];
      return `- ${name}${screen ? ` (${screen})` : ""}: ${keys.map((key) => plain(section[key])).join(" ")}`;
    }),
  ];
}

/**
 * /mcp.md: the MCP docs page, from the same `mcp_docs` messages it renders.
 * @param {{ heading: string, other_app?: string, sections: Record<string, Record<string, string>> }} docs
 *   the raw `mcp_docs` messages of one locale
 * @param {"he" | "en"} locale
 */
export function buildMcpMd(docs, locale) {
  // The title names the assistants from lib/ai-assistants.json, as the page does.
  const heading = docs.heading.replace("{assistants}", formatAiAssistants(locale));
  const lines = [`# ${heading}`, "", `- ${pageUrl(locale, "mcp")}`];
  for (const [id, section] of Object.entries(docs.sections)) {
    lines.push("", `## ${plain(section.title)}`, "");
    if (id === "connect") {
      lines.push(...connectLines(section, docs.other_app));
      continue;
    }
    for (const [key, value] of Object.entries(section)) {
      if (key === "title") continue;
      if (!key.startsWith("item_")) lines.push(plain(value), "");
      else if (id === "tools") lines.push(`- \`${key.slice(5)}\`: ${plain(value)}`);
      else lines.push(`- ${plain(value)}`);
    }
    for (const url of SECTION_URLS[id]?.(locale) ?? []) lines.push("", `- ${url}`);
    // Only these two sign in; the public search needs no account.
    if (id === "customers" || id === "business") lines.push("", plain(docs.sections.connect.sign_in));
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
 * The twin of a business page: the facts the page shows (MEH-4735), its URL
 * and the MCP tool that reads the rest. A catalog row has no products or
 * payment, so those sections are left out there (/llms-full.txt).
 * @param {any} p one approved business: a catalog row or the by-slug payload
 * @param {"he" | "en"} locale
 * @param {Date} [now]
 */
export function buildBusinessMd(p, locale, now = new Date()) {
  const path = encodeURI(producerPath(p) || "");
  const url = locale === "he" ? `${SITE_URL}${path}` : `${SITE_URL}/${locale}${path}`;
  const names = CATEGORY_NAMES[locale];
  const cats = (p.categories || []).map((c) => names[c?.slug]).filter(Boolean);
  const texts = [twinStatusLine(p, locale, now), asText(p.short_description), asText(p.description)];
  return join([
    `# ${oneLine(p.name)}`,
    "",
    ...texts.filter(Boolean).flatMap((text) => [text, ""]),
    ...[oneLine(p.city), cats.join(", ")].filter(Boolean).map((s) => `- ${s}`),
    ...contactLines(p, locale),
    `- ${url}`,
    `- MCP: \`get_business\` (slug \`${p.slug || p.id}\`): ${SITE_URL}/api/mcp`,
    ...businessSections(p, locale, now),
  // The marks keep «35–60» in order on a Hebrew screen; an agent reading plain text would not match it.
  ]).replace(/[\u2066-\u2069]/g, "");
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
