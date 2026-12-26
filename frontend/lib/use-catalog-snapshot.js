// @ts-check
"use client";

import { useEffect, useRef, useState } from "react";

import api from "@/lib/api";
import { catalogLengthComplete } from "@/lib/catalog-complete";
import { ProducersFeedSchema } from "@/lib/schemas";

/**
 * Module:   use-catalog-snapshot
 * Purpose:  MEH-2767 — the UNFILTERED catalog that home and /producers count
 *           their filter-chip gates on, so they count the same thing /map
 *           counts (useProducersFeed.catalogSnapshot: one GET /producers with
 *           no params). Before this, /producers counted its loaded pages and
 *           home counted the first screenful of its FILTERED results — so one
 *           catalog produced three different chip sets.
 * Returns:  { catalog, status: "pending"|"ready"|"failed", complete }
 *           — the input lib/producer-filters.js visibleAxisChips takes.
 *           `complete` reads the response's X-Total-Count, so whether the
 *           snapshot is the whole catalog is the server's answer, not a copy
 *           of its page-size constant.
 * Does NOT: filter anything, or feed what the page LISTS. It only decides
 *           which chips exist.
 *
 * Shared, not per mount (MEH-4088: also by the home mini-map, through
 * fetchCatalogSnapshot): the promise is cached at module level for
 * SNAPSHOT_TTL_MS, so home → /producers in the same tab reuses it, while a
 * long-lived tab still picks up a newly approved business within minutes. A
 * failure is not cached — the next mount tries again.
 */
const SNAPSHOT_TTL_MS = 5 * 60 * 1000;
let cached = null;
let cachedAt = 0;
// MEH-4088: whether this tab ever filled the snapshot (seed or fetch).
let filledOnce = false;
// MEH-3080: deferred hooks waiting for another reader (the mini-map) to ask.
const waiting = new Set();

/**
 * MEH-4088: the same cached promise, for a caller that is not a hook — the
 * home mini-map (components/HomepageMiniMap.jsx) plots this catalog instead
 * of sending its own GET /producers (34 KB gzipped twice on every home load).
 * @returns {Promise<{ catalog: any[], complete: boolean | undefined }>}
 */
export function fetchCatalogSnapshot() {
  if (cached && Date.now() - cachedAt > SNAPSHOT_TTL_MS) cached = null;
  if (!cached) {
    filledOnce = true;
    cachedAt = Date.now();
    const request = api
      .get("/producers")
      .then((response) => {
        const parsed = ProducersFeedSchema.safeParse(response.data);
        if (!parsed.success) throw new Error("malformed /producers payload");
        const total = Number(response.headers?.["x-total-count"]);
        // MEH-4400: the rows SENT decide completeness, by the server gate's own
        // rule (lib/catalog-chip-gate.js): a dropped row is not a row past the page.
        const sent = Array.isArray(response.data) ? response.data.length : parsed.data.length;
        const complete = catalogLengthComplete(sent, total);
        return { catalog: parsed.data, complete };
      })
      .catch((error) => {
        // Only clear the slot if it still holds THIS request — after a TTL
        // expiry a newer request may own it, and wiping that would refetch.
        if (cached === request) cached = null;
        throw error;
      });
    cached = request;
    for (const wake of [...waiting]) wake();
  }
  return cached;
}

/**
 * MEH-4088: hand the snapshot a catalog the server already read. That list is
 * the card list (slimCardList keeps one delivery_areas row per distinct fee
 * and free-from-a-total yes or no, the first photo only, no long description, and no null location fields),
 * so no reader of this snapshot may count delivery cities, read a description
 * or a second photo; today every reader takes flags, hours, locations and the delivery terms only. The home
 * page fetches the same unfiltered GET /producers for its first paint
 * (app/[locale]/page.js) — so the browser does not ask for it again. Only a
 * catalog the server called complete, that parses, and only when nothing is
 * cached yet; otherwise the hook fetches as before.
 * @param {unknown} catalog
 * @param {boolean | undefined} complete
 * @returns {boolean} whether the seed was taken
 */
function seedCatalogSnapshot(catalog, complete) {
  // First fill only: a page shown again on Back keeps its old server props,
  // and re-seeding them after the TTL would give an old list a fresh 5 minutes.
  if (filledOnce) return false;
  if (complete !== true || !Array.isArray(catalog)) return false;
  const parsed = ProducersFeedSchema.safeParse(catalog);
  if (!parsed.success) return false;
  filledOnce = true;
  cachedAt = Date.now();
  cached = Promise.resolve({ catalog: parsed.data, complete: true });
  return true;
}

/** Test hook: forget the cached snapshot. */
export function resetCatalogSnapshotCache() {
  cached = null;
  cachedAt = 0;
  filledOnce = false;
  waiting.clear();
}

/**
 * @param {{ catalog?: unknown, complete?: boolean, when?: () => boolean } | null} [seed]
 *   MEH-4088: the server's copy of the same catalog (seedCatalogSnapshot), read
 *   once on mount, and only if `when()` (read then, in the browser) says the
 *   server's read is this load's.
 * @param {{ defer?: boolean }} [options]
 *   MEH-3080: `defer` — do not ASK for the catalog while true; a seed, or a
 *   copy another reader already asked for, is still used. The status stays
 *   "pending" until it turns false, or until another reader (the home
 *   mini-map, fetchCatalogSnapshot) asks: the hook listens for that request
 *   and takes its answer. Home passes it while the server's counts stand in
 *   for the catalog (its page budget left the rows out). /producers passes it
 *   too, until its filter sheet opens (MEH-4519).
 */
export function useCatalogSnapshot(seed = null, { defer = false } = {}) {
  const [state, setState] = useState({ catalog: null, status: "pending", complete: undefined });
  const seededRef = useRef(false);
  useEffect(() => {
    if (!seededRef.current) {
      seededRef.current = true;
      if (seed && (!seed.when || seed.when())) seedCatalogSnapshot(seed.catalog, seed.complete);
    }
    let alive = true;
    const read = () =>
      fetchCatalogSnapshot()
        .then(({ catalog, complete }) => {
          if (alive) setState({ catalog, status: "ready", complete });
        })
        .catch(() => {
          if (alive) setState({ catalog: null, status: "failed", complete: undefined });
        });
    if (defer && !cached) {
      const wake = () => {
        waiting.delete(wake);
        if (alive) read();
      };
      waiting.add(wake);
      return () => {
        alive = false;
        waiting.delete(wake);
      };
    }
    read();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seeded once, on mount: a later seed is the same server read
  }, [defer]);
  return state;
}
