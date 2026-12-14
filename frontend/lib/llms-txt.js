// @ts-check
/**
 * Module:   llms-txt
 * Purpose:  The text of /llms.txt (llmstxt.org): the site summary, the main
 *           pages, and one line per approved business, so an AI assistant
 *           finds each business page by name, city and what it sells.
 * Touches:  nothing — pure. The route (app/llms.txt/route.js) fetches.
 *           The food types in «when to use» are the live top categories
 *           (lib/top-categories.js, MEH-4459), not a hand-written list.
 * Does NOT: fetch, cache or decide which businesses are approved — the
 *           listing endpoint only returns approved, non-test businesses.
 * Related:  app/llms.txt/route.js, lib/all-producers.js, lib/constants.js
 *           (SITE_DESCRIPTION, the summary line, ADR-043).
 * History:  MEH-3953 (was a static public/llms.txt with no businesses) ·
 *           MEH-3080 (11/12: a «דף הבית» section, since /index.md, the home
 *           page's Markdown twin, is this text).
 */
import { SITE_DESCRIPTION } from "@/lib/constants";
import { SITE_URL } from "@/lib/env";
import { producerPath } from "@/lib/producer-path";
// The Hebrew text that public/llms.txt carried, unchanged. It lives in a data
// file, not here: /llms.txt is Hebrew-only by design (no en version), and
// copy in code is held at zero by HebrewLiteralRatchet.test.js.
import COPY from "@/lib/llms-txt.json";
import { topCategoryList } from "@/lib/top-categories";


/** One line of free text: collapse whitespace, so a description never breaks the list. */
export const oneLine = (s) => String(s || "").replace(/\s+/g, " ").trim();

/**
 * @param {Array<{ id?: string, slug?: string|null, name?: string, city?: string|null, short_description?: string|null, categories?: Array<{ slug?: string }> }>|null} producers
 *   approved businesses, or null when the API was unreachable (the section is then left out).
 * @returns {string}
 */
export function buildLlmsTxt(producers) {
  // MEH-4459: the types follow the catalog; the old hand list is the fallback
  // when the backend did not answer.
  const typesHe = topCategoryList(producers || [], "he") || COPY.typesFallback;
  const typesEn = topCategoryList(producers || [], "en").toLowerCase() || COPY.typesFallbackEn;
  const whenToUse = COPY.whenToUse.replace("{types}", typesHe);
  const agentInstructions = COPY.agentInstructions.replace("{types}", typesEn);
  // MEH-3080 (11/12): /index.md is this text, the home page's Markdown twin,
  // so it says what the home page holds (COPY.home), after the page list.
  const parts = [COPY.title, "", SITE_DESCRIPTION, `\n${COPY.pages}`, `\n${COPY.home}`, `\n${whenToUse}`, `\n${agentInstructions}`];
  const rows = (producers || [])
    .filter((p) => p && p.name && (p.slug || p.id))
    .map((p) => {
      const path = encodeURI(producerPath(p) || "");
      const what = [oneLine(p.short_description), oneLine(p.city)].filter(Boolean).join(" · ");
      return `- [${oneLine(p.name).replace(/[[\]]/g, "")}](${SITE_URL}${path})${what ? `: ${what}` : ""}`;
    });
  if (rows.length) parts.push("", COPY.businessesHeading, "", ...rows);
  // MEH-4556: the llms.txt convention keeps secondary links under "## Optional".
  parts.push("", "## Optional", "", `- [llms-full.txt](${SITE_URL}/llms-full.txt): every page and business above in one Markdown file`);
  return `${parts.join("\n")}\n`;
}
