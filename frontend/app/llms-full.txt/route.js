// @ts-check
/**
 * MEH-4556: /llms-full.txt, the whole site for agents in one file: the
 * /llms.txt index, the content-page twins (/about, /map, /join/pricing, /mcp
 * and every page /llms.txt lists) and one twin per approved business. Hebrew,
 * like /llms.txt. If the API is unreachable the pages are still served,
 * without the businesses. Words: lib/llms-full.js, lib/agent-md-twin.js.
 */
import { llmsText, cachedCatalog } from "@/lib/llms-text";
import { buildLlmsFull } from "@/lib/llms-full";
import { twin } from "@/lib/agent-md-twin";
import { buildBusinessMd } from "@/lib/agent-twins";
import { LISTED_PAGES } from "@/lib/md-twins";

/** The hand-made twins first, then the listed pages. /producers is left out: its list is the businesses below. */
const PAGES = ["about", "map", "join/pricing", "mcp", ...[...LISTED_PAGES.keys()].filter((p) => p !== "producers")];

export async function GET() {
  const [head, producers] = await Promise.all([llmsText(), cachedCatalog()]);
  const pages = (await Promise.all(PAGES.map((p) => twin("he", p)))).filter((s) => s !== null);
  const businesses = (producers || []).filter((p) => p?.name && (p.slug || p.id)).map((p) => buildBusinessMd(p, "he"));
  return new Response(buildLlmsFull(head, [...pages, ...businesses]), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
