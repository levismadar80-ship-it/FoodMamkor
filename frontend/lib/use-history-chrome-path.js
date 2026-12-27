// @ts-check
"use client";

/**
 * Purpose: The path the header and bottom bar follow on Back/Forward, before the router catches up.
 */
import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { splitLocale } from "@/i18n/languages";

/** next-intl's pathname drops the public locale prefix; match the same key
 * when the browser updates its URL ahead of the App Router on Back/Forward.
 * @param {string} pathname
 */
export function chromePathFromLocation(pathname) {
  return splitLocale(pathname).bare.replace(/\/$/, "") || "/";
}

/** Resolve chrome from the history destination on the first restored frame.
 * Other navigation still follows the router; no component, filter or result
 * state is restored here.
 * @param {string | null} routerPath
 */
export function useHistoryChromePath(routerPath) {
  const committed = useRef(routerPath);
  const pending = useRef(/** @type {{from: string | null, to: string} | null} */ (null));
  const subscribeToHistory = useCallback((/** @type {() => void} */ notify) => {
    const syncHistory = () => {
      const to = chromePathFromLocation(window.location.pathname);
      if (to === committed.current) {
        if (!pending.current) return;
        pending.current = null;
      } else {
        pending.current = { from: committed.current, to };
      }
      notify();
    };
    window.addEventListener("popstate", syncHistory, true);
    return () => window.removeEventListener("popstate", syncHistory, true);
  }, []);
  const restored = useSyncExternalStore(subscribeToHistory, () => pending.current, () => null);
  useLayoutEffect(() => {
    committed.current = routerPath;
    if (pending.current?.from !== routerPath) pending.current = null;
  }, [routerPath]);
  return restored && restored.from === routerPath ? restored.to : routerPath;
}
