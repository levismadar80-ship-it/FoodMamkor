// @ts-check
import { useEffect, useState } from "react";

import api from "@/lib/api";
import { axisApiParam } from "@/lib/filter-taxonomy";

/**
 * Module:   use-facet-counts
 * Purpose:  MEH-4239 — how many businesses each choice in the «סינון» panel
 *           leaves, asked of the same list the page shows. GET /producers with
 *           `facets=true` answers in the X-Facet-Counts header; `limit=1`
 *           because only the numbers are read.
 * Does NOT: decide what a missing number means (components/FilterSheet.jsx:
 *           no number is drawn), or hold the page's filters — the caller hands
 *           over the params of the list it shows.
 * Related:  backend/app/services/search_service.py facet_counts
 *
 * Asked only while the panel is open. A failure leaves the panel without
 * numbers; it never hides a choice.
 */
const DEBOUNCE_MS = 150;

/**
 * @param {unknown} raw the X-Facet-Counts header
 * @returns {Record<string, number> | null}
 */
export function readFacetCounts(raw) {
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return Object.fromEntries(Object.entries(parsed).filter(([, n]) => Number.isInteger(n) && n >= 0));
  } catch {
    return null;
  }
}

/**
 * The number for one filter axis, or null when the server sent none for it.
 * A boolean param is keyed by its name, a valued one by `name:value`.
 * @param {Record<string, number> | null | undefined} counts
 * @param {string} key
 * @returns {number | null}
 */
export function facetCountFor(counts, key) {
  const [name, value] = axisApiParam(key);
  return counts?.[value === true ? name : `${name}:${value}`] ?? null;
}

/**
 * @param {boolean} open whether the panel is on screen
 * @param {Record<string, unknown> | null} params the params of the list the
 *   page shows, or null when the server cannot count that list
 * @returns {Record<string, number> | null}
 */
export function useFacetCounts(open, params) {
  const [answer, setAnswer] = useState(/** @type {{ counts: Record<string, number> | null } | null} */ (null));
  const wanted = open && params ? JSON.stringify(params) : "";
  useEffect(() => {
    if (!wanted) return undefined;
    let stale = false;
    // One request for a run of quick taps, like the list's own debounce on /map.
    const timer = setTimeout(() => {
      api
        .get("/producers", { params: { ...JSON.parse(wanted), facets: true, limit: 1, offset: 0 } })
        .then((r) => { if (!stale) setAnswer({ counts: readFacetCounts(r.headers?.["x-facet-counts"]) }); })
        .catch(() => { if (!stale) setAnswer(null); });
    }, DEBOUNCE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [wanted]);
  // The last numbers stay up while the next ones load, so a tap does not
  // blink them all away; a closed panel shows none.
  return wanted ? (answer?.counts ?? null) : null;
}
