// @ts-check
/**
 * MEH-2109 (Ora `schemamap`): the Schema Feed, one JSON-LD FoodEstablishment
 * per approved business (lib/schema-feed.js). Cached like /llms.txt.
 */
import { cachedCatalog } from "@/lib/llms-text";
import { buildSchemaFeed } from "@/lib/schema-feed";

export async function GET() {
  const producers = await cachedCatalog();
  // An empty feed would read as «no businesses»; say the API is down instead.
  if (!producers) return new Response(null, { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "60" } });
  return new Response(buildSchemaFeed(producers), { headers: { "Content-Type": "application/jsonl; charset=utf-8" } });
}
