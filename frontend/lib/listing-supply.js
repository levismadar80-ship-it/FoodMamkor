// @ts-check
import "server-only";

/**
 * Module:   listing-supply
 * Purpose:  MEH-2369 — how many public items each "something happening" hub
 *           (/events, /experiences, /group-buys, /rescue) would list right now, so the
 *           sitemap and each hub's metadata can tell an empty shelf from a
 *           real one.
 * Touches:  Railway backend over HTTP via serverFetch (no DB).
 * Does NOT: gate client navigation (that is lib/use-*-nav-gate.js), and does
 *           NOT 404 an empty hub — the page still renders its empty state for
 *           a reader who arrives by link; it just stops being offered to
 *           search engines.
 *           MEH-4060: also the four yes/no answers the conditional nav links
 *           start from (getNavSupply), read once per layout render.
 * Related:  app/sitemap.js, app/[locale]/{events,experiences,group-buys}/page.js,
 *           backend/app/routers/{events,experiences,group_buys}.py.
 *
 * Each count reads the SAME endpoint the hub itself lists from, so the hub and
 * these counts cannot disagree.
 *
 * `null` means "unknown" (network error, non-2xx, unexpected body). Callers
 * decide what unknown means for them, and the two decide differently on
 * purpose:
 *   - the sitemap omits an unknown hub (an absent entry costs discovery
 *     latency; a listed empty page is an indexing fault — mirrors MEH-1935);
 *   - metadata keeps an unknown hub indexable (a backend wobble must never
 *     de-index a real page — the MEH-1754 lesson).
 */
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";
import { supplyFromCounts } from "@/lib/nav-supply-rules";

export const HUBS = Object.freeze({
  events: { path: "/events", endpoint: "/events" },
  experiences: { path: "/experiences", endpoint: "/experiences/count" },
  groupBuys: { path: "/group-buys", endpoint: "/group-buys" },
  // MEH-3265: /rescue was never in the sitemap. It joins on the same rule as
  // the other hubs (known supply >= 1), and only while the pilot flag is on:
  // the page notFound()s and the API 404s with it off. Same-day bags make the
  // entry flap between sitemap builds; that is accepted — an empty rescue
  // list offered to Google every morning is the MEH-2369 fault.
  // REUSES: lib/rescue.js rescueBagsEnabled() — read inline, as
  // lib/use-hub-nav-gate.js does, so this module stays free of the generated
  // rescue schemas.
  rescue: {
    path: "/rescue",
    endpoint: "/rescue/offers",
    enabled: () => process.env.NEXT_PUBLIC_RESCUE_BAGS_ENABLED === "true",
  },
});

/** Turns one response body into a count, or null when the shape is wrong. */
export function countFromBody(hubKey, body) {
  if (hubKey === "experiences") {
    const n = body?.count;
    return Number.isInteger(n) && n >= 0 ? n : null;
  }
  return Array.isArray(body) ? body.length : null;
}

async function fetchCount(hubKey) {
  try {
    const { enabled } = HUBS[hubKey];
    if (enabled && !enabled()) return null;
    // Short timeout, no retry: this count sits in front of each hub's
    // generateMetadata, so a slow backend must not hold the page's first byte
    // for serverFetch's default 8s x 3 attempts. Unknown is a safe answer.
    const res = await serverFetch(
      `${API_URL}${HUBS[hubKey].endpoint}`,
      { next: { revalidate: 3600 } },
      { timeoutMs: 2500, retries: 0 },
    );
    if (!res.ok) return null;
    return countFromBody(hubKey, await res.json());
  } catch {
    return null;
  }
}

/** @returns {Promise<number|null>} */
export function getHubCount(hubKey) {
  return fetchCount(hubKey);
}

/** @returns {Promise<{events: number|null, experiences: number|null, groupBuys: number|null, rescue: number|null}>} */
export async function getAllHubCounts() {
  const keys = Object.keys(HUBS);
  const counts = await Promise.all(keys.map(fetchCount));
  return /** @type {{events: number|null, experiences: number|null, groupBuys: number|null, rescue: number|null}} */ (
    Object.fromEntries(keys.map((k, i) => [k, counts[i]]))
  );
}

/**
 * How many upcoming public events there are, capped at 1: the nav link's
 * question is "is there one?", and it asks `GET /events/upcoming` — the feed
 * lib/use-events-nav-gate.js asked from the browser — not `GET /events`, which
 * the hub lists from and which a past event can still sit in.
 * @returns {Promise<number | null>}
 */
async function fetchUpcomingEventsCapped() {
  try {
    const res = await serverFetch(
      `${API_URL}/events/upcoming?limit=1`,
      { next: { revalidate: 3600 } },
      { timeoutMs: 2500, retries: 0 },
    );
    if (!res.ok) return null;
    const body = await res.json();
    return Array.isArray(body) ? body.length : null;
  } catch {
    return null;
  }
}

/**
 * MEH-4060: the answers the conditional nav links are drawn from, for the
 * layout. Same for every visitor, cached for an hour like the layout itself,
 * and `null` per link when the backend did not answer — the browser hook then
 * asks for itself, so a backend wobble at render time costs a late link, never
 * a missing one.
 * A pilot that is off is a known «no», not an unknown: nothing should ask.
 * @returns {Promise<import("@/lib/nav-supply-rules").NavSupply>}
 */
export async function getNavSupply() {
  const rescueOn = HUBS.rescue.enabled();
  const [eventsUpcoming, experiences, groupBuys, rescue] = await Promise.all([
    fetchUpcomingEventsCapped(),
    fetchCount("experiences"),
    fetchCount("groupBuys"),
    rescueOn ? fetchCount("rescue") : Promise.resolve(0),
  ]);
  return supplyFromCounts({ eventsUpcoming, experiences, groupBuys, rescue });
}

/** Sitemap rule: list a hub only when it is known to have at least one item. */
export function hubBelongsInSitemap(count) {
  return typeof count === "number" && count >= 1;
}

/** Metadata rule: noindex only a hub that is known to be empty. */
export function hubRobots(count) {
  return count === 0 ? { index: false, follow: true } : undefined;
}
