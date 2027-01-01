// @ts-check
/**
 * Module:   agent-md-twin
 * Purpose:  The Markdown twin of one page path (MEH-2109): the hand-made
 *           twins (/about, /map, /join/pricing, /mcp), every page /llms.txt
 *           lists, and a business by slug. Shared by the twin route
 *           (app/agent-md/[...path]/route.js) and /llms-full.txt (MEH-4556),
 *           so both say the same.
 * Touches:  next-intl messages, the cached catalog (lib/llms-text.js),
 *           GET /producers/by-slug for one business.
 * Does NOT: answer a request or decide who gets Markdown (lib/md-twins.js).
 * History:  MEH-2109 (in the route); MEH-4556 (moved here, 10/12/2026);
 *           MEH-4735 (a business is read whole, not from its catalog row).
 */
import "server-only";
import { getTranslations } from "next-intl/server";
import { buildAboutMd, buildMapMd } from "@/lib/page-md";
import { buildPricingMd } from "@/lib/pricing-md";
import { comingPricesToday, pricingCopyValuesToday } from "@/lib/pricing-today";
import { rescueBagsEnabled } from "@/lib/rescue";
import { API_URL, SITE_URL } from "@/lib/env";
import { PRODUCER_CACHE } from "@/lib/producer-cache";
import { serverFetch } from "@/lib/server-fetch";
import { buildBusinessMd, buildListedPageMd, buildMcpMd, findBusiness } from "@/lib/agent-twins";
import { LISTED_PAGES } from "@/lib/md-twins";
import { cachedCatalog } from "@/lib/llms-text";
import { localePrefix } from "@/i18n/languages";

// This repo's own doc names. They are never a business, so they answer 404
// even while the catalog is down (e2e flow 23 asserts it on the live site).
const REPO_DOCS = new Set(["CLAUDE", "AGENTS", "HANDOFF", "ROADMAP"]);

/** Thrown when a twin needs the backend and it did not answer. */
export const NO_CATALOG = Symbol("no-catalog");

async function catalog() {
  const producers = await cachedCatalog();
  if (!producers) throw NO_CATALOG;
  return producers;
}

/**
 * The whole business, as its page reads it: the catalog row has no products
 * or payment. Null = no such business, or gone. Any other failure is
 * «try later» (503), never a half-empty twin an assistant would quote.
 * @param {string} slug
 */
async function businessDetail(slug) {
  const url = `${API_URL}/producers/by-slug/${encodeURIComponent(slug)}`;
  const res = await serverFetch(url, PRODUCER_CACHE).catch(() => /* serverFetch reported the failure; null makes the caller answer without the business details */ null);
  if (res && [404, 410].includes(res.status)) return null;
  if (!res?.ok) throw NO_CATALOG;
  return res.json();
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
    const bags = rescueBagsEnabled();
    const md = buildPricingMd(t, bags, await pricingCopyValuesToday(), await comingPricesToday(bags));
    // buildPricingMd links the Hebrew page; the English twin links its own.
    return md.replaceAll(`${SITE_URL}/join/pricing`, `${SITE_URL}${localePrefix(locale)}/join/pricing`);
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
  // The catalog knows the slug's own casing. It leaves out a business on
  // vacation, whose page is open, so a slug it lacks is still asked for.
  const row = findBusiness(await catalog(), path);
  const business = await businessDetail(row?.slug ?? path);
  return business ? buildBusinessMd(business, locale) : null;
}
