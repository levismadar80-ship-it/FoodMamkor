// @ts-check
/**
 * Module:   whats-on-ssr
 * Purpose:  Reads the «מה קורה» strip's lists on the server, so the home page
 *           draws the strip in its first HTML and nothing is inserted above
 *           the closing blocks after the page has painted.
 * Touches:  GET /events/upcoming, /experiences, /group-buys and (pilot on)
 *           /rescue/offers through serverFetch, kept with the page.
 * Does NOT: parse rows (components/HomeWhatsOn.jsx does, with the same
 *           schemas it uses for its own read). A list that fails is null,
 *           which the strip reads as "ask from the browser".
 * History:  MEH-4110 (creation).
 */
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";
import { WHATS_ON_FEEDS } from "@/lib/whats-on-feeds";

/**
 * @param {number} revalidateSeconds
 * @returns {Promise<Record<string, unknown[] | null>>} one list per enabled feed
 */
export async function fetchWhatsOnSeed(revalidateSeconds) {
  const feeds = Object.entries(WHATS_ON_FEEDS).filter(([, feed]) =>
    feed.enabled(),
  );
  const lists = await Promise.all(
    feeds.map(async ([, feed]) => {
      try {
        const query = feed.params
          ? `?${new URLSearchParams(Object.entries(feed.params).map(([k, v]) => [k, String(v)]))}`
          : "";
        const res = await serverFetch(`${API_URL}${feed.endpoint}${query}`, {
          next: { revalidate: revalidateSeconds },
        });
        if (!res.ok) return null;
        const json = await res.json();
        return Array.isArray(json) ? json : null;
      } catch {
        return null;
      }
    }),
  );
  return Object.fromEntries(feeds.map(([type], index) => [type, lists[index]]));
}
