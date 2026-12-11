// @ts-check
/**
 * MEH-2109: the Markdown twin of a content page. next.config.js rewrites
 * `/<path>.md` here (after the filesystem, so /index.md, /llms.md and
 * /pricing.md keep their own routes): /about.md, /en/about.md, /map.md,
 * /join/pricing.md, /mcp.md, every page /llms.txt lists, and a business by
 * its slug (/<slug>.md). The middleware also rewrites here when an agent asks
 * a page itself for Markdown (lib/md-twins.js). Any other path answers 404
 * with a Markdown body (Ora `markdown-url-fallback` · `agent-friendly-404`).
 * Words: lib/page-md.js, lib/agent-twins.js.
 */
import { getTranslations } from "next-intl/server";
import { buildAboutMd, buildMapMd, buildNotFoundMd, parseMdPath } from "@/lib/page-md";
import { buildPricingMd } from "@/lib/pricing-md";
import { rescueBagsEnabled } from "@/lib/rescue";
import { SITE_URL } from "@/lib/env";
import { buildBusinessMd, buildListedPageMd, buildMcpMd, findBusiness } from "@/lib/agent-twins";
import { LISTED_PAGES } from "@/lib/md-twins";
import { cachedCatalog } from "@/lib/llms-text";

/** Thrown when a twin needs the catalog and the backend did not answer. */
const NO_CATALOG = Symbol("no-catalog");

async function catalog() {
  const producers = await cachedCatalog();
  if (!producers) throw NO_CATALOG;
  return producers;
}

// MEH-2109: a twin repeats its HTML page word for word; `noindex` keeps it
// out of search results (the HTML page is the one to rank). Agents still read it.
const HEADERS = {
  "Content-Type": "text/markdown; charset=utf-8",
  Vary: "Accept",
  "X-Robots-Tag": "noindex",
};

/**
 * @param {"he" | "en"} locale
 * @param {string} path
 * @returns {Promise<string | null>}
 */
async function twin(locale, path) {
  if (path === "about") {
    const t = await getTranslations({ locale, namespace: "about.consumer" });
    const tAbout = await getTranslations({ locale, namespace: "about" });
    return buildAboutMd(t, tAbout, locale);
  }
  if (path === "map") {
    return buildMapMd(await getTranslations({ locale, namespace: "seo.map" }), locale);
  }
  if (path === "join/pricing") {
    const t = await getTranslations({ locale, namespace: "pricing.page" });
    const md = buildPricingMd(t, rescueBagsEnabled());
    // buildPricingMd links the Hebrew page; the English twin links its own.
    return locale === "he" ? md : md.replaceAll(`${SITE_URL}/join/pricing`, `${SITE_URL}/${locale}/join/pricing`);
  }
  if (path === "mcp") {
    const t = await getTranslations({ locale });
    return buildMcpMd(t.raw("mcp_docs"), locale);
  }
  return otherTwin(locale, path);
}

/**
 * A page /llms.txt lists, or a business by slug.
 * @param {"he" | "en"} locale
 * @param {string} path
 */
async function otherTwin(locale, path) {
  const listed = LISTED_PAGES.get(path);
  if (listed) return buildListedPageMd(listed, path, locale, path === "producers" ? await catalog() : null);
  if (!path || path.includes("/")) return null;
  const business = findBusiness(await catalog(), path);
  return business ? buildBusinessMd(business, locale) : null;
}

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
