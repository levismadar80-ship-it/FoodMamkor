// @ts-check
"use client";

/**
 * Module:   use-client-store
 * Purpose:  Browser-only values a component draws from (is this the client
 *           yet, does a media query match, what does localStorage say),
 *           read through `useSyncExternalStore` instead of
 *           `useEffect(() => setX(read()), [])` (MEH-4467).
 *           - The server render and the hydration both use the server value,
 *             so nothing mismatches (no React 418).
 *           - A component mounted after hydration (client navigation) gets
 *             the browser's value in its first render: no one-frame flash of
 *             the server value, which the effect version always painted.
 *           - A media query re-renders on change; storage re-renders on the
 *             `storage` event (another tab) and on `notifyClientStore()`
 *             (this tab wrote it).
 *           `useUrlSearch` is the query string a form prefills from.
 * Does NOT: read the clock (lib/use-israel-today.js `useNow` /
 *           `useIsraelToday`), or fetch (lib/use-api.js).
 * Related:  eslint react-hooks/set-state-in-effect, ratcheted in
 *           scripts/checks/eslint-ratchet-baseline.tsv.
 */

import { useCallback, useState, useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};
const onClient = () => true;
const onServer = () => false;

/**
 * False on the server and while hydrating, true from then on.
 * For markup that only makes sense in the browser (a portal, a value from
 * `navigator`), where the server must draw the same thing as the hydration.
 *
 * @returns {boolean}
 */
export function useHydrated() {
  return useSyncExternalStore(noopSubscribe, onClient, onServer);
}

/**
 * Whether a media query matches: `null` on the server and while hydrating
 * (not known yet), then a boolean that follows the query.
 *
 * @param {string} query e.g. "(min-width: 768px)"
 * @returns {boolean | null}
 */
export function useMediaQuery(query) {
  const subscribe = useCallback(
    /** @param {() => void} onChange */
    (onChange) => {
      if (typeof window.matchMedia !== "function") return () => {};
      const mql = window.matchMedia(query);
      mql.addEventListener?.("change", onChange);
      return () => mql.removeEventListener?.("change", onChange);
    },
    [query]
  );
  const read = useCallback(
    () => (typeof window.matchMedia === "function" ? window.matchMedia(query).matches : null),
    [query]
  );
  return useSyncExternalStore(subscribe, read, () => null);
}

/** @type {Set<() => void>} */
const storageListeners = new Set();

/**
 * Tell every `useStoredValue` reader that this tab changed storage. The
 * `storage` event only fires in OTHER tabs.
 */
export function notifyClientStore() {
  for (const listener of storageListeners) listener();
}

/** @param {() => void} onChange */
function subscribeStorage(onChange) {
  storageListeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    storageListeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * A value read from browser storage (or any client-only source that a write
 * in this tab announces with `notifyClientStore()`).
 *
 * `read` must return the same value for the same storage contents: a string,
 * a number, a boolean or null. Parse an object outside the hook (useMemo on
 * the string), or the snapshot changes on every read and React loops.
 *
 * @template T
 * @param {() => T} read client read; may throw (private mode), which reads as `serverValue`
 * @param {T} serverValue what the server and the hydration draw
 * @returns {T}
 */
export function useStoredValue(read, serverValue) {
  const safeRead = useCallback(() => {
    try {
      return read();
    } catch {
      return serverValue;
    }
  }, [read, serverValue]);
  return useSyncExternalStore(subscribeStorage, safeRead, () => serverValue);
}

/** No clock on the server: a client component prerendered under
 *  `cacheComponents` must not read it (frontend.md, MEH-3987). */
const momentOnClient = () => (typeof window === "undefined" ? null : new Date());

/**
 * "Now", read once when the component mounts in the browser: `null` on the
 * server and while hydrating. For a value that must not move under the
 * visitor's finger (a chip that appears only while something is open), where
 * `useNow` (lib/use-israel-today.js) would re-render it every minute.
 *
 * At most one page view stale, on purpose: a page kept alive on Back
 * (React Activity) keeps the moment it mounted with. The effect this
 * replaced re-read the clock on Back; nothing these callers decide (an
 * open-now chip, today's highlight) is worth a re-render under the
 * visitor's finger. A caller that must follow the clock uses `useNow`.
 *
 * @returns {Date | null}
 */
export function useMountMoment() {
  const hydrated = useHydrated();
  const [moment] = useState(momentOnClient);
  return hydrated ? moment : null;
}

const readUrlSearch = () => window.location.search;

/**
 * The page's query string (`location.search`, "" on the server and while
 * hydrating), for a form that prefills from `?topic=` / `?name=` once. Not
 * `useSearchParams`, which needs a Suspense boundary in the page. Re-read on
 * every render, so a client navigation to another query is seen; a caller
 * seeds its form only when the string changes (render-phase guard).
 * @returns {string}
 */
export function useUrlSearch() {
  return useSyncExternalStore(noopSubscribe, readUrlSearch, () => "");
}
