// @ts-check
/**
 * Module:   join-recent
 * Purpose:  The newest listed businesses that have a logo, for the row on /join
 *           and on each /join/for/<type> page.
 * Touches:  GET /producers?sort=newest — the public list, which already holds
 *           only approved businesses and never a test one (is_business in
 *           backend/app/services/producer_listing.py).
 * Does NOT: draw the row (components/join/RecentBusinesses.jsx).
 * Related:  lib/join-type-listing.js (the same read, by type).
 * History:  MEH-4619; moved out of RecentBusinesses.jsx, unchanged, so that
 *           lib/ does not import a component (MEH-4467).
 */
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";

export const RECENT_MAX = 6;
// Fewer than 3 logos under a plural «בתי עסק» heading reads as an empty shop (cold read 21/12).
export const RECENT_MIN = 3;
// Read more than shown: some newest businesses have no logo yet.
const FETCH_LIMIT = 24;
const REVALIDATE_SECONDS = 3600;

/**
 * The newest businesses that have a logo, at most RECENT_MAX.
 * @param {unknown} rows
 * @returns {Array<{ id: string, name: string, slug: string | null, logo_url: string }>}
 */
export function pickRecent(rows) {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row) => row && typeof row === "object" && typeof row.logo_url === "string" && row.logo_url && typeof row.name === "string")
    .filter((row) => (row.kind ?? "producer") === "producer")
    .slice(0, RECENT_MAX)
    .map((row) => ({ id: String(row.id), name: row.name, slug: row.slug ?? null, logo_url: row.logo_url }));
}

/**
 * The public list for `query`, fail-soft: [] when the API does not answer.
 * @param {string} query  e.g. "sort=newest" or "category=3&category=7"
 */
export async function fetchStrip(query) {
  return (await fetchStripOrNull(query)) ?? [];
}

/**
 * The same read, null when it failed, so a caller can tell «none» from «unknown».
 * @param {string} query
 * @param {{ signal?: AbortSignal }} [options]
 */
export async function fetchStripOrNull(query, { signal } = {}) {
  try {
    const res = await serverFetch(`${API_URL}/producers?${query}&limit=${FETCH_LIMIT}`, {
      next: { revalidate: REVALIDATE_SECONDS },
      signal,
    });
    if (!res.ok) return null;
    return pickRecent(await res.json());
  } catch {
    // serverFetch reported a failed read; null leaves the strip out
    return null;
  }
}
