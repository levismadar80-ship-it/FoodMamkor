// @ts-check
/**
 * Module:   md-twins
 * Purpose:  Which page paths have a Markdown twin, and whether a request asks
 *           for Markdown (MEH-2109, Ora `markdown-negotiation`,
 *           `agent-ua-markdown`, `markdown-url-fallback`, `agent-friendly-404`).
 *           An agent that sends `Accept: text/markdown`, or an assistant that
 *           fetches for a person (ChatGPT-User, Claude-User, Perplexity-User)
 *           and does not ask for HTML, gets the page's Markdown twin at the
 *           page's own URL. A browser always asks for text/html, so a person
 *           still gets the page.
 * Touches:  nothing — pure, so the middleware (edge) and the twin route share it.
 * Does NOT: build a twin (lib/page-md.js) or answer a request
 *           (app/agent-md/[...path]/route.js, app/index.md/route.js).
 * Related:  lib/llms-txt.json (the listed pages), lib/static-routes.json.
 * History:  MEH-2109 (creation, 09/12/2026).
 */
import COPY from "./llms-txt.json";
import staticRoutes from "./static-routes.json";
import { isLocale } from "../i18n/languages.js";

/** Twins with their own builder in lib/page-md.js / lib/pricing-md.js. */
export const BUILT = ["about", "map", "join/pricing", "mcp"];

/**
 * The pages /llms.txt lists, keyed by path: `- [title](url): what it is`.
 * Each listed page gets a twin made from its own line, so an agent that
 * follows a link from /llms.txt and adds `.md` never gets the HTML shell.
 * @type {Map<string, { title: string, about: string }>}
 */
export const LISTED_PAGES = new Map(
  String(COPY.pages)
    .split("\n")
    .map((line) => line.match(/^- \[([^\]]+)\]\(https:\/\/mehamakor\.co\.il\/([^)]*)\): (.+)$/))
    .filter((m) => m !== null)
    .map((m) => [/** @type {RegExpMatchArray} */ (m)[2], { title: m[1], about: m[3] }]),
);

const STATIC = new Set(staticRoutes.routes);
const AGENT_UA = /\b(ChatGPT-User|Claude-User|Perplexity-User)\b/i;

/**
 * The q value a media type gets in an Accept header (0 when it is not named).
 * @param {string} accept
 * @param {string} type
 */
function qOf(accept, type) {
  for (const part of accept.toLowerCase().split(",")) {
    const [media, ...params] = part.trim().split(";");
    if (media.trim() !== type) continue;
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    const n = q ? Number(q.slice(2)) : 1;
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

/**
 * Does this request want Markdown rather than HTML?
 * @param {string} method
 * @param {string | null} accept
 * @param {string | null} userAgent
 */
export function wantsMarkdown(method, accept, userAgent) {
  if (method !== "GET" && method !== "HEAD") return false;
  const a = accept || "";
  const md = qOf(a, "text/markdown");
  const html = qOf(a, "text/html");
  if (md > 0 && md >= html) return true;
  // An assistant fetching for a person, that takes any format: */* or nothing.
  return AGENT_UA.test(userAgent || "") && html === 0;
}

/**
 * Where the Markdown of a page path is served, or null when the page has no
 * twin (it then answers HTML, as before). The home page is /index.md. A
 * single segment that is not a real route is a business slug or a page that
 * does not exist; the twin route answers the business, or a Markdown 404.
 * @param {string} pathname
 * @returns {string | null}
 */
export function markdownTwinPath(pathname) {
  const parts = pathname.split("/").filter(Boolean);
  const locale = isLocale(parts[0]) ? parts[0] : null;
  const rest = (locale ? parts.slice(1) : parts).join("/");
  if (rest === "") return "/index.md";
  if (BUILT.includes(rest) || LISTED_PAGES.has(rest)) return `/agent-md${pathname}`;
  const segs = rest.split("/");
  if (segs.length === 1 && !STATIC.has(segs[0].toLowerCase())) return `/agent-md${pathname}`;
  return null;
}
