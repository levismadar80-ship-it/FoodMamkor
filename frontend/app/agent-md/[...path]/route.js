// @ts-check
/**
 * MEH-2109: the Markdown twin of a content page. next.config.js rewrites
 * `/<path>.md` here (after the filesystem, so /index.md, /llms.md and
 * /pricing.md keep their own routes): /about.md, /en/about.md, /map.md,
 * /join/pricing.md, /mcp.md, every page /llms.txt lists, and a business by
 * its slug (/<slug>.md). The middleware also rewrites here when an agent asks
 * a page itself for Markdown (lib/md-twins.js). Any other path answers 404
 * with a Markdown body (Ora `markdown-url-fallback` · `agent-friendly-404`).
 * Words: lib/page-md.js, lib/agent-twins.js; the twin itself: lib/agent-md-twin.js.
 */
import { getTranslations } from "next-intl/server";
import { buildNotFoundMd, parseMdPath } from "@/lib/page-md";
import { NO_CATALOG, twin } from "@/lib/agent-md-twin";

// MEH-2109: a twin repeats its HTML page word for word; `noindex` keeps it
// out of search results (the HTML page is the one to rank). Agents still read it.
const HEADERS = {
  "Content-Type": "text/markdown; charset=utf-8",
  Vary: "Accept",
  "X-Robots-Tag": "noindex",
};

/** @param {Request} _req @param {{ params: Promise<{ path: string[] }> }} ctx */
export async function GET(_req, ctx) {
  const { locale, path } = parseMdPath((await ctx.params).path);
  let body;
  try {
    body = await twin(locale, path);
  } catch (e) {
    if (e !== NO_CATALOG) throw e;
    // A real business must not read as «not found» while the API is down.
    return new Response("# 503\n\nTry again in a minute.\n", {
      status: 503,
      headers: { ...HEADERS, "Cache-Control": "no-store", "Retry-After": "60" },
    });
  }
  if (body !== null) return new Response(body, { headers: HEADERS });
  const t = await getTranslations({ locale, namespace: "errors.not_found" });
  return new Response(buildNotFoundMd(t, locale), { status: 404, headers: HEADERS });
}
