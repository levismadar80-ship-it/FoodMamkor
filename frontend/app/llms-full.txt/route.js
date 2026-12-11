// @ts-check
/**
 * MEH-4556: /llms-full.txt, the whole site for agents in one file: the
 * /llms.txt index, the content-page twins (/about, /map, /join/pricing, /mcp
 * and every other page /llms.txt lists) and one twin per approved business.
 * Hebrew, like /llms.txt. If the API is unreachable the pages are still
 * served, without the businesses. Words: lib/llms-full.js, lib/agent-md-twin.js.
 */
import { llmsText, cachedCatalog } from "@/lib/llms-text";
import { buildLlmsFull } from "@/lib/llms-full";
import { twin } from "@/lib/agent-md-twin";
import { buildBusinessMd } from "@/lib/agent-twins";
import { BUILT, LISTED_PAGES } from "@/lib/md-twins";

/**
 * Each page once: the hand-made twins, then the listed pages that have none.
 * /producers is left out: its list is the business twins below.
 */
const PAGES = [...BUILT, ...[...LISTED_PAGES.keys()].filter((path) => path !== "producers" && !BUILT.includes(path))];

/** Cached like /llms.txt (MEH-3987: a route handler caches only through "use cache"). */
async function llmsFullText() {
  "use cache";
  const [head, producers] = await Promise.all([llmsText(), cachedCatalog()]);
  const twins = await Promise.all(PAGES.map((path) => twin("he", path)));
  const pages = twins.filter((section) => section !== null);
  const businesses = (producers || [])
    .filter((producer) => producer?.name && (producer.slug || producer.id))
    .map((producer) => buildBusinessMd(producer, "he"));
  return buildLlmsFull(head, [...pages, ...businesses]);
}

export async function GET() {
  return new Response(await llmsFullText(), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
