// @ts-check
"use client";

/**
 * Module:   use-scoped-search
 * Purpose:  One page-side half of the scoped search for events, experiences,
 *           group buys and surprise bags: the query, the rows it leaves, and
 *           what the header needs to open the page's own search form.
 * Does NOT: decide what a page searches (lib/offer-search.js SEARCH_SCOPES).
 */
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useTranslations } from "next-intl";
import OfferScopedSearch from "@/components/OfferScopedSearch";
import { SEARCH_SCOPES, offersMatching } from "@/lib/offer-search";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Keep the query in the address, so Back from an offer finds it again. */
/** @param {string} query */
function writeQuery(query) {
  const url = new URL(window.location.href);
  if ((url.searchParams.get("q") ?? "") === query) return;
  if (query) url.searchParams.set("q", query);
  else url.searchParams.delete("q");
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
}

/**
 * @param {string} route a key of SEARCH_SCOPES
 * @param {{ ownsUrl?: boolean }} [options] `ownsUrl: false` for a page that
 *   already reads and writes its whole address (EventsClient).
 */
export function useScopedSearch(route, { ownsUrl = true } = {}) {
  const t = useTranslations("search.offer_scope");
  const scope = SEARCH_SCOPES[route];
  const [query, setState] = useState("");
  const setQuery = useCallback((/** @type {string} */ next) => {
    setState(next);
    if (ownsUrl) writeQuery(next);
  }, [ownsUrl]);
  // Read after hydration, before the first paint: the server draws the whole list.
  useIsomorphicLayoutEffect(() => {
    if (ownsUrl) setState(new URLSearchParams(window.location.search).get("q")?.trim().slice(0, 120) ?? "");
  }, [ownsUrl]);
  const filter = useCallback((/** @type {any[]} */ rows) => offersMatching(rows, query, scope.fields, scope.kindWords), [query, scope]);
  const label = t(scope.label);
  /** What the header gets. A page with nothing to search hands over no search
   * of its own, so the bar goes back to the whole site: «חיפוש בחוויות» on an
   * empty page could only ever answer «nothing found».
   * @param {boolean} hasRows */
  const panelFor = (hasRows) => (!hasRows && !query ? {} : {
    searchLabel: label,
    /** @param {{ close: () => void, searchSite: (query: string) => void }} actions */
    scopedSearch: ({ close, searchSite }) => <OfferScopedSearch initialQuery={query} label={label}
      placeholder={t(scope.placeholder)} searchSite={searchSite}
      onCommit={(/** @type {string} */ next) => { setQuery(next); close(); }} />,
  });
  return { query, setQuery, filter, panelFor };
}
