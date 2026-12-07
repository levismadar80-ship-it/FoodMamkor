// @ts-check
/**
 * MEH-2109: the Markdown twin of a content page. next.config.js rewrites
 * `/<path>.md` here (after the filesystem, so /index.md, /llms.md and
 * /pricing.md keep their own routes): /about.md, /en/about.md, /map.md,
 * /join/pricing.md. Any other `.md` path answers 404 with a Markdown body
 * (Ora `markdown-url-fallback` · `agent-friendly-404`). Words: lib/page-md.js.
 */
import { getTranslations } from "next-intl/server";
import { buildAboutMd, buildMapMd, buildNotFoundMd, parseMdPath } from "@/lib/page-md";
import { buildPricingMd } from "@/lib/pricing-md";
import { rescueBagsEnabled } from "@/lib/rescue";
import { SITE_URL } from "@/lib/env";

const HEADERS = { "Content-Type": "text/markdown; charset=utf-8", Vary: "Accept" };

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
  return null;
}

/** @param {Request} _req @param {{ params: Promise<{ path: string[] }> }} ctx */
export async function GET(_req, ctx) {
  const { locale, path } = parseMdPath((await ctx.params).path);
  const body = await twin(locale, path);
  if (body !== null) return new Response(body, { headers: HEADERS });
  const t = await getTranslations({ locale, namespace: "errors.not_found" });
  return new Response(buildNotFoundMd(t, locale), { status: 404, headers: HEADERS });
}
