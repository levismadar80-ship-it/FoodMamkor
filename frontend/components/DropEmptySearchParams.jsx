// @ts-check
"use client";
/**
 * Module:   DropEmptySearchParams
 * Purpose:  Once the page has hydrated, remove the named query params whose
 *           value is empty («?q=») from the address bar, so the URL says what
 *           the page shows.
 * Does NOT: change the route, fetch, or touch a param that has a value; the
 *           page's own filter state is ProducersClient's (`syncUrl`).
 * Related:  components/ProducersClient.jsx (the search form's `name="q"`, the
 *           no-JS / pre-hydration fallback, MEH-3153).
 * History:  MEH-3153 follow-up (15/12/2026): an Enter on an emptied search box
 *           before React hydrated was a native GET to «/producers?q=». The
 *           page then showed no search but kept the empty «?q=» forever,
 *           because syncUrl writes only on a filter action (WebKit flake in
 *           e2e flows/17-producers-search.spec.ts:46, train 17b).
 */
import { useEffect } from "react";

/**
 * @param {URL} url
 * @param {string[]} names
 * @returns {string | null} the same path with the empty params removed, or
 *   null when there is nothing to remove.
 */
export function withoutEmptyParams(url, names) {
  const params = new URLSearchParams(url.search);
  let changed = false;
  for (const name of names) {
    if (params.has(name) && params.getAll(name).every((value) => !value.trim())) {
      params.delete(name);
      changed = true;
    }
  }
  if (!changed) return null;
  const qs = params.toString();
  const query = qs ? `?${qs}` : "";
  return `${url.pathname}${query}${url.hash}`;
}

/** @param {{ names: string[] }} props */
export default function DropEmptySearchParams({ names }) {
  const key = names.join(",");
  useEffect(() => {
    // A child's effect runs before the app router's own mount effect, which is
    // where Next patches history.replaceState to update its canonical URL. A
    // native call made now would leave the router holding «?q=», and its next
    // history write would put it back; one macrotask later the patch is in.
    const timer = setTimeout(() => {
      const next = withoutEmptyParams(new URL(globalThis.location.href), key.split(","));
      // Same path, query only: replaceState, as ProducersClient's syncUrl does
      // (MEH-1294); not a route change, so no router round-trip. State must be
      // null: Next's patch skips its own URL update for a state that already
      // carries its «__NA» mark (next/dist/client/components/app-router.js),
      // and it copies its internal state over a null itself.
      if (next) globalThis.history.replaceState(null, "", next);
    }, 0);
    return () => clearTimeout(timer);
  }, [key]);
  return null;
}
