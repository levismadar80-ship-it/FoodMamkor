// @ts-check
/**
 * Module:   whats-on-ssr
 * Purpose:  Reads the «מה קורה» strip's lists on the server, so the home page
 *           draws the strip in its first HTML and nothing is inserted above
 *           the closing blocks after the page has painted.
 * Touches:  GET /events/upcoming, /experiences, /group-buys and (pilot on)
 *           /rescue/offers through lib/server-first-json.js (one attempt,
 *           2.5 s, kept as long as the page: HOME_CACHE, MEH-4825).
 * Does NOT: parse rows (components/HomeWhatsOn.jsx does, with the same
 *           schemas it uses for its own read). A list that fails is null,
 *           which the strip reads as "ask from the browser".
 * History:  MEH-4110 (creation).
 */
import { HOME_CACHE } from "@/lib/producer-cache";
import { serverFirstJson } from "@/lib/server-first-json";
import { WHATS_ON_FEEDS, WHATS_ON_MAX_CARDS } from "@/lib/whats-on-feeds";

/**
 * Rows kept per list. The strip shows WHATS_ON_MAX_CARDS of a type at most;
 * twice that leaves room for rows it will drop (an unusable date, an
 * experience by arrangement) without the page carrying a whole catalog
 * (MEH-3891: one long list put this page over its byte budget).
 */
export const WHATS_ON_SEED_ROWS = WHATS_ON_MAX_CARDS * 2;

const NO_DATE = "\uffff";

/**
 * The soonest rows of one list. ISO dates and timestamps sort as text; a row
 * with no date sorts last, where the cap drops it first.
 * @param {any[]} rows
 * @param {string} sortKey
 */
function soonest(rows, sortKey) {
  const when = (row) => (typeof row?.[sortKey] === "string" ? row[sortKey] : NO_DATE);
  return [...rows].sort((a, b) => when(a).localeCompare(when(b))).slice(0, WHATS_ON_SEED_ROWS);
}

/** @returns {Promise<Record<string, unknown[] | null>>} one list per enabled feed */
export async function fetchWhatsOnSeed() {
  const feeds = Object.entries(WHATS_ON_FEEDS).filter(([, feed]) => feed.enabled());
  const lists = await Promise.all(
    feeds.map(async ([, feed]) => {
      const params = Object.entries(feed.params ?? {}).map(([key, value]) => [key, String(value)]);
      const query = params.length ? `?${new URLSearchParams(params)}` : "";
      const rows = await serverFirstJson(`${feed.endpoint}${query}`, Array.isArray, HOME_CACHE);
      return rows ? soonest(rows, feed.sortKey) : null;
    }),
  );
  return Object.fromEntries(feeds.map(([type], index) => [type, lists[index]]));
}
