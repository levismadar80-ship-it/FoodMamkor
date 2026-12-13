// @ts-check
/**
 * Module:   schema-feed
 * Purpose:  The schema.org Schema Feed of the catalog (MEH-2109, Ora
 *           `schemamap`): one JSON-LD FoodEstablishment per approved business,
 *           one per line, and the schemamap that points crawlers at it.
 * Touches:  nothing — pure. The routes (app/schema-feed.jsonl,
 *           app/schemamap.xml) fetch the catalog.
 * Does NOT: build the business node: that is lib/seo.js buildJsonLd, the same
 *           node the business page carries, so the two never disagree.
 * History:  MEH-2109 (creation, 09/12/2026).
 */
import { buildJsonLd } from "@/lib/seo";
import { SITE_URL } from "@/lib/env";

const FEED_URL = `${SITE_URL}/schema-feed.jsonl`;

/**
 * @param {Array<any> | null} producers the approved catalog (list rows)
 * @returns {string} JSON Lines, one FoodEstablishment per business
 */
export function buildSchemaFeed(producers) {
  const lines = (producers || [])
    .filter((p) => p && p.name && (p.slug || p.id))
    .map((p) => {
      const graph = buildJsonLd(p, "he")?.["@graph"] || [];
      const node = graph.find((n) => n?.["@type"] === "FoodEstablishment");
      return node ? JSON.stringify({ "@context": "https://schema.org", ...node }) : null;
    })
    .filter(Boolean);
  return lines.length ? `${lines.join("\n")}\n` : "";
}

/** The schemamap. No lastmod: the feed changes with the catalog, not on a date we know. */
export function buildSchemamap() {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:sf="http://schema.org/schemas/schemafeed/0.1">',
    "  <url>",
    `    <loc>${FEED_URL}</loc>`,
    "    <sf:contentType>structuredData/schema.org</sf:contentType>",
    "  </url>",
    "</urlset>",
    "",
  ].join("\n");
}
