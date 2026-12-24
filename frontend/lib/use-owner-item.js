// @ts-check
"use client";

/**
 * Module:   use-owner-item
 * Purpose:  one event, workshop or recipe of the owner's, for its edit screen:
 *           sends anyone who is not a business to the login page, reads the
 *           item, and keeps «it is not yours or not there» apart from «the
 *           read failed». The three screens each said «not found» for both.
 * Does NOT: save anything, or retry on its own (`retry` is the owner's tap).
 * Used by:  producer/dashboard/{events,experiences,recipes}/[id]/edit/page.js,
 *           which draw the states with OwnerItemState (components/dashboard).
 * Related:  lib/use-owner-list.js (the same for a list) · lib/errors.js.
 * History:  MEH-4467 (creation).
 */

import { useEffect, useState } from "react";
import { useRouter } from "@/i18n/navigation";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { isRefusal } from "@/lib/errors";

/** @param {string} path e.g. "/events/<id>" */
export function useOwnerItem(path) {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [item, setItem] = useState(/** @type {any} */ (null));
  const [problem, setProblem] = useState(/** @type {null | "missing" | "failed"} */ (null));
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setProblem(null);
    setAttempt((n) => n + 1);
  };

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== "producer") {
      router.push("/login");
      return;
    }
    let cancelled = false; // an older answer never overrides a newer one
    api
      .get(path)
      .then((r) => {
        if (!cancelled) setItem(r.data);
      })
      .catch((error) => {
        if (!cancelled) setProblem(isRefusal(error) ? "missing" : "failed");
      });
    return () => {
      cancelled = true;
    };
  }, [user, authLoading, router, path, attempt]);

  return { allowed: !authLoading && Boolean(user), item, problem, retry };
}
