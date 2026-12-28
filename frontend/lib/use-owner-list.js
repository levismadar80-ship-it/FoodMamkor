// @ts-check
"use client";

/**
 * Module:   use-owner-list
 * Purpose:  a business's own list («האירועים שלי», «הסדנאות והחוויות שלי»): sends anyone
 *           who is not a business to the login page, loads the list once, and
 *           keeps «the request failed» apart from «the list is empty».
 * Does NOT: change rows (the page edits them through `setItems`) or retry on
 *           its own (`retry` is the owner's tap on «נסו שוב»).
 * Used by:  producer/dashboard/events/page.js · producer/dashboard/experiences/page.js · lib/use-owner-item.js.
 */

import { useEffect, useState } from "react";
import { useRouter } from "@/i18n/navigation";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { deleteOnItsWay } from "@/lib/use-undo-delete";

/** @param {string} path e.g. "/events/mine" */
export function useOwnerList(path) {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState(/** @type {any[] | null} */ (null));
  const [loadError, setLoadError] = useState(/** @type {unknown} */ (null));

  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setLoadError(null);
    setAttempt((n) => n + 1);
  };

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== "producer") {
      router.push("/login");
      return;
    }
    let cancelled = false; // an older answer never overrides a newer one
    // A row she deleted a moment ago, on the page she just left, goes first.
    const read = () => api.get(path);
    (deleteOnItsWay()?.then(read) ?? read())
      .then((r) => {
        if (cancelled) return;
        setItems(r.data);
        setLoadError(null);
      })
      .catch((error) => {
        if (!cancelled) setLoadError(error);
      });
    return () => {
      cancelled = true;
    };
  }, [user, authLoading, router, path, attempt]);

  const allowed = !authLoading && user?.role === "producer";
  return { user, allowed, items, setItems, loadError, loadFailed: loadError !== null, retry };
}
