// @ts-check
/**
 * Module:   agent-md-twin
 * Purpose:  The Markdown twin of one page path (MEH-2109): the hand-made
 *           twins (/about, /map, /join/pricing, /mcp), every page /llms.txt
 *           lists, and a business by slug. Shared by the twin route
 *           (app/agent-md/[...path]/route.js) and /llms-full.txt (MEH-4556),
 *           so both say the same.
 * Touches:  next-intl messages, the cached catalog (lib/llms-text.js).
 * Does NOT: answer a request or decide who gets Markdown (lib/md-twins.js).
 * History:  MEH-2109 (in the route); MEH-4556 (moved here, 10/12/2026).
 */
import "server-only";
import { getTranslations } from "next-intl/server";
import { buildAboutMd, buildMapMd } from "@/lib/page-md";
import { buildPricingMd } from "@/lib/pricing-md";
import { pricingCopyValuesToday } from "@/lib/pricing-today";
import { rescueBagsEnabled } from "@/lib/rescue";
import { SITE_URL } from "@/lib/env";
import { buildBusinessMd, buildListedPageMd, buildMcpMd, findBusiness } from "@/lib/agent-twins";
import { LISTED_PAGES } from "@/lib/md-twins";
import { cachedCatalog } from "@/lib/llms-text";

// This repo's own doc names. They are never a business, so they answer 404
// even while the catalog is down (e2e flow 23 asserts it on the live site).
const REPO_DOCS = new Set(["CLAUDE", "AGENTS", "HANDOFF", "ROADMAP"]);

/** Thrown when a twin needs the catalog and the backend did not answer. */
export const NO_CATALOG = Symbol("no-catalog");

async function catalog() {
  const producers = await cachedCatalog();
  if (!producers) throw NO_CATALOG;
  return producers;
}

/**
 * @param {"he" | "en"} locale
 * @param {string} path
 * @returns {Promise<string | null>}
 */
export async function twin(locale, path) {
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
    const md = buildPricingMd(t, rescueBagsEnabled(), await pricingCopyValuesToday());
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
  if (!path || path.includes("/") || REPO_DOCS.has(path)) return null;
  const business = findBusiness(await catalog(), path);
  return business ? buildBusinessMd(business, locale) : null;
}
