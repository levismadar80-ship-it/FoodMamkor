// @ts-check
import "server-only";

/**
 * Module:   listing-supply
 * Purpose:  MEH-2369 — how many public items each "something happening" hub
 *           (/events, /experiences, /group-buys, /rescue) would list right now, so the
 *           sitemap and each hub's metadata can tell an empty shelf from a
 *           real one.
 * Touches:  Railway backend over HTTP via serverFetch (no DB).
 * Does NOT: decide what a nav link does in the browser (that is
 *           lib/use-*-nav-gate.js, which start from getNavSupply), and does
 *           NOT 404 an empty hub — the page still renders its empty state for
 *           a reader who arrives by link; it just stops being offered to
 *           search engines.
 *           MEH-4060: also the four yes/no answers the conditional nav links
 *           start from (getNavSupply), read once per layout render.
 * Related:  app/sitemap.js, app/[locale]/{events,experiences,group-buys}/page.js,
 *           backend/app/routers/{events,experiences,group_buys}.py.
 *
 * Each hub count reads the SAME endpoint the hub itself lists from, so the hub
 * and these counts cannot disagree. The nav's events answer is the exception:
 * it reads `/events/upcoming` (fetchUpcomingEventsCapped says why).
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

// A failed read is not stored by Next's data cache, so without this a backend
// that hangs on one feed would cost every page render its own 2.5 s timeout
// (a whole `next build`, and each request to a dynamic route). After a failure
// that ONE feed answers «unknown» at once for SUPPLY_PAUSE_MS; the other feeds
// keep answering. Per server instance or build worker.
// MEH-3987: the pause is an elapsed time, so it is measured on the monotonic
// clock (`performance.now()`). The wall clock is a value a prerender may not
// read under cacheComponents, and nothing here needs the date.
const SUPPLY_PAUSE_MS = 30_000;
/** @type {Map<string, number>} */
const pausedUntil = new Map();
/** Test seam: forget the pauses a failing case left behind. */
export function resetSupplyPauses() {
  pausedUntil.clear();
}

// During `next build` nobody waits on a first byte, and an unknown is not a
// one-page cost: the first failure pauses the feed for SUPPLY_PAUSE_MS, longer
// than a whole static generation, so every prerendered page is baked with
// «unknown» and its first visitor sees the nav links arrive late (17/12: the
// first reads aborted at 2.5 s while the CI backend was busy, 661 pages in
// 21 s, spec 57 red on 30 pages in WebKit). A build waits longer instead; a
// backend that is really down still costs one timeout per feed, then the pause.
const REQUEST_TIMEOUT_MS = 2500;
const BUILD_TIMEOUT_MS = 15_000;
const supplyTimeoutMs = () =>
  process.env.NEXT_PHASE === "phase-production-build" ? BUILD_TIMEOUT_MS : REQUEST_TIMEOUT_MS;

/**
 * One supply read: the parsed body, or null on any failure.
 * @param {string} path
 * @param {AbortSignal} [signal] the caller's own time limit
 * @returns {Promise<unknown>}
 */
async function readSupply(path, signal) {
  if (performance.now() < (pausedUntil.get(path) ?? 0)) return null;
  try {
    // Short timeout, no retry: this read sits in front of each hub's
    // generateMetadata and of the layout, so a slow backend must not hold the
    // page's first byte for serverFetch's default 8s x 3 attempts. Unknown is
    // a safe answer.
    const res = await serverFetch(
      `${API_URL}${path}`,
      { next: { revalidate: 3600 }, signal },
      { timeoutMs: supplyTimeoutMs(), retries: 0 },
    );
    if (res.ok) return (await res.json()) ?? null;
    console.warn(`[listing-supply] ${path} answered ${res.status}; unknown for ${SUPPLY_PAUSE_MS / 1000}s`);
  } catch (error) {
    // The caller ran out of time; that says nothing about the feed, so no pause.
    if (signal?.aborted) return null;
    console.warn(`[listing-supply] ${path} failed (${error?.name ?? "error"}); unknown for ${SUPPLY_PAUSE_MS / 1000}s`);
  }
  pausedUntil.set(path, performance.now() + SUPPLY_PAUSE_MS);
  return null;
}

async function fetchCount(hubKey, signal) {
  const { enabled, endpoint } = HUBS[hubKey];
  if (enabled && !enabled()) return null;
  const body = await readSupply(endpoint, signal);
  return body === null ? null : countFromBody(hubKey, body);
}

/** @returns {Promise<number|null>} */
export function getHubCount(hubKey) {
  return fetchCount(hubKey);
}

/**
 * @param {{ signal?: AbortSignal }} [options] the caller's own time limit
 * @returns {Promise<{events: number|null, experiences: number|null, groupBuys: number|null, rescue: number|null}>}
 */
export async function getAllHubCounts({ signal } = {}) {
  const keys = Object.keys(HUBS);
  const counts = await Promise.all(keys.map((key) => fetchCount(key, signal)));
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
  const body = await readSupply("/events/upcoming?limit=1");
  return Array.isArray(body) ? body.length : null;
}

/**
 * MEH-4060: the answers the conditional nav links are drawn from, for the
 * layout. Same for every visitor, cached like the layout itself, and `null`
 * per link when the backend did not answer (or that feed is paused after a
 * failure, see readSupply). The browser hook reads for itself either way, so
 * an unknown at render time costs a late link, never a missing one.
 * A pilot that is off is a known «no», not an unknown: nothing should ask.
 * @returns {Promise<import("@/lib/nav-supply-rules").NavSupply>}
 */
export async function getNavSupply() {
  const rescueOn = HUBS.rescue.enabled();
  const [eventsUpcoming, experiences, groupBuys, rescue, tab] = await Promise.all([
    fetchUpcomingEventsCapped(),
    fetchCount("experiences"),
    fetchCount("groupBuys"),
    rescueOn ? fetchCount("rescue") : Promise.resolve(0),
    /** @type {Promise<{ shown?: unknown } | null>} */ (readSupply("/opportunities-tab")),
  ]);
  const opportunitiesTab = typeof tab?.shown === "boolean" ? tab.shown : null;
  return { ...supplyFromCounts({ eventsUpcoming, experiences, groupBuys, rescue }), opportunitiesTab };
}

/** Sitemap rule: list a hub only when it is known to have at least one item. */
export function hubBelongsInSitemap(count) {
  return typeof count === "number" && count >= 1;
}

/** Metadata rule: noindex only a hub that is known to be empty. */
export function hubRobots(count) {
  return count === 0 ? { index: false, follow: true } : undefined;
}
