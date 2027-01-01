// @ts-check
"use client";

/**
 * Module:   use-admin-list
 * Purpose:  A signed-in list screen's read (an admin queue, an owner's list):
 *           the rows, whether the first answer is still on its way, the
 *           error, and `reload` for after a write. Built on useUserApi, so a
 *           list is read once per key and cached across visits (MEH-3536).
 *           Replaces the hand-written `load()` that set `loading` and called
 *           itself from an effect (MEH-4467, react-hooks/set-state-in-effect).
 * Does NOT: turn an error into copy (the screen does, with its own key), or
 *           write (a write stays `api.post`, then `reload()`).
 * Related:  lib/use-api.js (the read layer).
 * History:  MEH-4467 (creation; the admin recipes, experiences, reports,
 *           kashrut, users, outreach and businesses queues; then group
 *           buys, reviews and the owner's recipes list).
 *
 * One behaviour differs from the effect version, on purpose: after a write,
 * `reload()` keeps the list on screen while the new answer loads, instead of
 * swapping it for the loading skeleton. A new key (another tab or filter) has
 * no answer yet, so it shows the skeleton as before, unless the screen
 * passes SWR's `keepPreviousData` (the users table keeps the old rows, dimmed,
 * while a filter loads, MEH-4168).
 */

import { unstable_serialize, useSWRConfig } from "swr";
import { apiKey, useUserApi } from "@/lib/use-api";
import { useAuth } from "@/lib/auth-context";

/**
 * @param {string | null} path  null = no request yet
 * @param {{ params?: Record<string, unknown>, view?: string, transform?: (data: any) => any } & import("swr").SWRConfiguration} [options]
 *   `params` for the query string; `transform` (with `view`) as in use-api.js; the rest goes to SWR (e.g. `onError` for
 *   a screen that toasts a failed read)
 */
export function useAdminList(path, options = {}) {
  // No deduping: a queue that is opened again always reads again (a tab an
  // admin left a moment ago may have changed), and a key whose rows a write
  // dropped never waits on the read from before the write.
  const { data, error, isValidating, mutate } = useUserApi(path, { dedupingInterval: 0, ...options });
  // The cache this screen reads from (a test's own cache too).
  const { mutate: mutateCache } = useSWRConfig();
  const { user } = useAuth();
  const shown = path
    ? unstable_serialize(apiKey(path, { params: options.params, view: options.view, userId: user?.id ?? null }))
    : null;
  return {
    /** @type {any[]} */
    rows: Array.isArray(data) ? data : [],
    data,
    // No answer yet for this key, and no error: includes the moment before
    // auth has loaded, and a visitor who is not signed in (no request is
    // ever sent; the admin layout sends her to login first).
    loading: data === undefined && !error,
    // A request is in flight, first or not: a screen that dims its rows
    // during a reload reads this.
    validating: Boolean(isValidating),
    /** @type {any} */
    error: error ?? null,
    // After a write: the list on screen reads again and stays on screen
    // meanwhile.
    reload: async () => {
      if (path) {
        // Other tabs, filters and searches of this queue are dropped, so a
        // later visit loads them fresh (with its loading row, as before)
        // instead of showing rows from before the write.
        await mutateCache(
          (key) => Array.isArray(key) && key[0] === path && unstable_serialize(key) !== shown,
          undefined,
          { revalidate: false },
        );
      }
      return mutate();
    },
    // A local change after a write whose answer is the new row: replaces the
    // cached list without another read.
    /** @param {(rows: any[]) => any[]} change */
    update: (change) =>
      mutate((prev) => change(Array.isArray(prev) ? prev : []), { revalidate: false }),
  };
}
