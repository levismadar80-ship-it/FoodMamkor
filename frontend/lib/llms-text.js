// @ts-check
/**
 * Module:   llms-text
 * Purpose:  The cached text of /llms.txt, shared by its Markdown twins
 *           /index.md and /llms.md (MEH-2109), so all three say the same; and
 *           the cached catalog the other agent files read (cachedCatalog).
 * Touches:  GET /producers through catalogForCache (the catalog walk).
 * Does NOT: build the text (lib/llms-txt.js) or answer a request (the routes).
 * History:  MEH-3953 (in app/llms.txt/route.js); MEH-2109 (moved here).
 */
import "server-only";
import { catalogForCache } from "@/lib/catalog-for-cache";
import { buildLlmsTxt } from "@/lib/llms-txt";

/**
 * MEH-3987: with cacheComponents a route handler is cached only through a
 * "use cache" function, so the hour this file was rebuilt at (`revalidate`)
 * is declared here. A build without the businesses is kept for a minute only.
 */
export async function llmsText() {
  "use cache";
  return buildLlmsTxt(await cachedCatalog());
}

/**
 * MEH-2109: the one cached catalog the agent files share (/llms.txt, the
 * Markdown twins, the Schema Feed), so a cold start walks GET /producers once.
 * null when the backend did not answer.
 */
export async function cachedCatalog() {
  "use cache";
  return catalogForCache();
}
