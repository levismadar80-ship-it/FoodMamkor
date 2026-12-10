// @ts-check
/**
 * MEH-2109 (Ora `schemamap`): the schemamap (a sitemap of Schema Feeds),
 * named by robots.txt `Schemamap:`. Its one entry is /schema-feed.jsonl.
 */
import { buildSchemamap } from "@/lib/schema-feed";

export async function GET() {
  return new Response(buildSchemamap(), { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
