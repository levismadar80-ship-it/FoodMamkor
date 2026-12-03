// @ts-check
/**
 * Module:   llms-text
 * Purpose:  The cached text of /llms.txt, shared by its Markdown twins
 *           /index.md and /llms.md (MEH-2109), so all three say the same.
 * Touches:  GET /producers through fetchAllProducers (the catalog walk).
 * Does NOT: build the text (lib/llms-txt.js) or answer a request (the routes).
 * History:  MEH-3953 (in app/llms.txt/route.js); MEH-2109 (moved here).
 */
import "server-only";
import { cacheLife } from "next/cache";
import { fetchAllProducers } from "@/lib/all-producers";
import { buildLlmsTxt } from "@/lib/llms-txt";

/**
 * MEH-3987: with cacheComponents a route handler is cached only through a
 * "use cache" function, so the hour this file was rebuilt at (`revalidate`)
 * is declared here. A build without the businesses is kept for a minute only.
 */
export async function llmsText() {
  "use cache";
  let producers = null;
  try {
    producers = await fetchAllProducers();
  } catch {
    producers = null;
  }
  if (producers) cacheLife("hours");
  else cacheLife({ stale: 60, revalidate: 60, expire: 3600 });
  return buildLlmsTxt(producers);
}
